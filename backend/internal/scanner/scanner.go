package scanner

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Status describes the live availability result of a domain.
type Status string

const (
	StatusAvailable Status = "available"
	StatusTaken     Status = "taken"
	StatusUnknown   Status = "unknown"
)

// Result holds authoritative verification details for a single domain.
type Result struct {
	Domain       string   `json:"domain"`
	Stem         string   `json:"stem"`
	TLD          string   `json:"tld"`
	Status       Status   `json:"status"`
	Source       string   `json:"source"`     // rdap, whois, dns
	Confidence   string   `json:"confidence"` // registry, dns
	Registrar    string   `json:"registrar,omitempty"`
	CreatedAt    string   `json:"createdAt,omitempty"`
	ExpiresAt    string   `json:"expiresAt,omitempty"`
	Nameservers  []string `json:"nameservers,omitempty"`
	DNSRecords   []string `json:"dnsRecords,omitempty"`
	CheckedAtMS  int64    `json:"checkedAtMs"`
	LatencyMS    int64    `json:"latencyMs"`
	ErrorMessage string   `json:"errorMessage,omitempty"`
}

type cacheEntry struct {
	res       Result
	expiresAt time.Time
}

type hostGuard struct {
	sem          chan struct{}
	mu           sync.Mutex
	nextAllowed  time.Time
	cooldownTill time.Time
}

// Scanner performs rate-limit-safe, multi-layer domain availability checks
// using DNS-first fast-path, per-host pacing, circuit breakers, authoritative RDAP, and WHOIS.
type Scanner struct {
	httpClient *http.Client
	resolver   *net.Resolver
	cacheMu    sync.RWMutex
	cache      map[string]cacheEntry
	cacheTTL   time.Duration
	maxWorkers int

	guardMu sync.Mutex
	guards  map[string]*hostGuard
}

// New creates a Scanner with polite rate-limiting, circuit breakers, and bounded concurrency.
func New() *Scanner {
	return &Scanner{
		httpClient: &http.Client{
			Timeout: 4 * time.Second,
			Transport: &http.Transport{
				MaxIdleConns:        48,
				MaxIdleConnsPerHost: 4,
				IdleConnTimeout:     30 * time.Second,
			},
		},
		resolver: &net.Resolver{
			PreferGo: true,
		},
		cache:      make(map[string]cacheEntry, 1024),
		cacheTTL:   15 * time.Minute,
		maxWorkers: 8,
		guards:     make(map[string]*hostGuard),
	}
}

// Known authoritative RDAP base URLs (from IANA RDAP DNS bootstrap).
var rdapServers = map[string]string{
	"com":    "https://rdap.verisign.com/com/v1/domain/",
	"net":    "https://rdap.verisign.com/net/v1/domain/",
	"org":    "https://rdap.publicinterestregistry.org/rdap/domain/",
	"dev":    "https://pubapi.registry.google/rdap/domain/",
	"app":    "https://pubapi.registry.google/rdap/domain/",
	"page":   "https://pubapi.registry.google/rdap/domain/",
	"ai":     "https://rdap.identitydigital.services/rdap/domain/",
	"io":     "https://rdap.identitydigital.services/rdap/domain/",
	"co":     "https://rdap.registry.co/domain/",
	"xyz":    "https://rdap.centralnic.com/xyz/domain/",
	"tech":   "https://rdap.centralnic.com/tech/domain/",
	"cloud":  "https://rdap.registry.cloud/rdap/domain/",
	"studio": "https://rdap.identitydigital.services/rdap/domain/",
	"design": "https://rdap.nic.design/domain/",
	"nl":     "https://rdap.sidn.nl/domain/",
	"uk":     "https://rdap.nominet.uk/uk/domain/",
	"me":     "https://rdap.identitydigital.services/rdap/domain/",
	"sh":     "https://rdap.identitydigital.services/rdap/domain/",
}

// Known WHOIS servers for TCP port 43 verification fallback.
var whoisServers = map[string]string{
	"com": "whois.verisign-grs.com",
	"net": "whois.verisign-grs.com",
	"org": "whois.pir.org",
	"io":  "whois.nic.io",
	"ai":  "whois.nic.ai",
	"co":  "whois.registry.co",
	"nl":  "whois.domain-registry.nl",
	"jp":  "whois.jprs.jp",
	"de":  "whois.denic.de",
	"eu":  "whois.eu",
	"uk":  "whois.nic.uk",
	"gg":  "whois.gg",
	"so":  "whois.nic.so",
	"sh":  "whois.nic.sh",
	"me":  "whois.nic.me",
	"to":  "whois.tonic.to",
}

func (s *Scanner) getHostGuard(host string) *hostGuard {
	s.guardMu.Lock()
	defer s.guardMu.Unlock()
	g, ok := s.guards[host]
	if !ok {
		g = &hostGuard{sem: make(chan struct{}, 2)}
		s.guards[host] = g
	}
	return g
}

func (s *Scanner) acquireHost(ctx context.Context, host string, minGap time.Duration) (func(), bool) {
	g := s.getHostGuard(host)
	g.mu.Lock()
	if time.Now().Before(g.cooldownTill) {
		g.mu.Unlock()
		return nil, false
	}
	g.mu.Unlock()

	select {
	case g.sem <- struct{}{}:
	case <-ctx.Done():
		return nil, false
	}

	g.mu.Lock()
	now := time.Now()
	if now.Before(g.cooldownTill) {
		g.mu.Unlock()
		<-g.sem
		return nil, false
	}
	wait := time.Until(g.nextAllowed)
	if wait > 0 {
		g.nextAllowed = g.nextAllowed.Add(minGap)
	} else {
		g.nextAllowed = now.Add(minGap)
	}
	g.mu.Unlock()

	if wait > 0 {
		timer := time.NewTimer(wait)
		select {
		case <-timer.C:
		case <-ctx.Done():
			timer.Stop()
			<-g.sem
			return nil, false
		}
	}

	return func() { <-g.sem }, true
}

func (s *Scanner) tripCooldown(host string, retryAfter time.Duration) {
	if retryAfter < 30*time.Second {
		retryAfter = 60 * time.Second
	}
	if retryAfter > 5*time.Minute {
		retryAfter = 5 * time.Minute
	}
	g := s.getHostGuard(host)
	g.mu.Lock()
	g.cooldownTill = time.Now().Add(retryAfter)
	g.mu.Unlock()
}

// Check verifies a single domain with full RDAP detail (used for exact match & inspector).
func (s *Scanner) Check(ctx context.Context, stem, tld string) Result {
	return s.checkInternal(ctx, stem, tld, true)
}

// CheckBatchItem uses DNS-first fast-path to minimize registry RDAP/WHOIS traffic and avoid rate limits.
func (s *Scanner) CheckBatchItem(ctx context.Context, stem, tld string, detailed bool) Result {
	return s.checkInternal(ctx, stem, tld, detailed)
}

func (s *Scanner) checkInternal(ctx context.Context, stem, tld string, detailed bool) Result {
	stem = strings.ToLower(strings.TrimSpace(stem))
	tld = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(tld), "."))
	domain := stem + "." + tld

	if cached, ok := s.getCache(domain); ok {
		if !detailed || cached.Source == "rdap" || cached.Status == StatusAvailable {
			cached.Source = cached.Source + "+cache"
			return cached
		}
	}

	start := time.Now()
	checkCtx, cancel := context.WithTimeout(ctx, 4800*time.Millisecond)
	defer cancel()

	res := Result{
		Domain:      domain,
		Stem:        stem,
		TLD:         tld,
		Status:      StatusUnknown,
		CheckedAtMS: time.Now().UnixMilli(),
	}

	// Fast DNS NS check first: if active NS records exist and caller doesn't need full RDAP metadata,
	// return Taken immediately without spending any RDAP/WHOIS quota!
	ns := s.lookupNS(checkCtx, domain)
	if len(ns) > 0 && !detailed {
		res.Status = StatusTaken
		res.Source = "dns"
		res.Confidence = "dns"
		res.Nameservers = ns
		res.LatencyMS = time.Since(start).Milliseconds()
		s.putCache(domain, res)
		return res
	}

	// Authoritative RDAP (with per-host pacing & 429 circuit breaker)
	if rdapBase, ok := rdapServers[tld]; ok {
		if rdapRes, ok := s.checkRDAP(checkCtx, rdapBase, domain, stem, tld); ok {
			res = rdapRes
			if len(res.Nameservers) == 0 && len(ns) > 0 {
				res.Nameservers = ns
			}
			if res.Status == StatusAvailable && len(ns) > 0 {
				res.Status = StatusTaken
				res.Source = "dns"
				res.Confidence = "dns"
			}
			res.LatencyMS = time.Since(start).Milliseconds()
			res.CheckedAtMS = time.Now().UnixMilli()
			if res.Status != StatusUnknown {
				s.putCache(domain, res)
			}
			return res
		}
	}

	// If DNS NS already proved Taken (and RDAP was rate-limited/unavailable), return Taken cleanly.
	if len(ns) > 0 {
		res.Status = StatusTaken
		res.Source = "dns"
		res.Confidence = "dns"
		res.Nameservers = ns
		res.LatencyMS = time.Since(start).Milliseconds()
		s.putCache(domain, res)
		return res
	}

	// Polite TCP WHOIS fallback (with per-host pacing & cooldown) for TLDs without RDAP.
	if whoisHost, ok := whoisServers[tld]; ok {
		if wStatus, registrar, ok := s.checkWHOIS(checkCtx, whoisHost, domain); ok {
			res.Status = wStatus
			res.Registrar = registrar
			res.Source = "whois"
			res.Confidence = "registry"
			res.LatencyMS = time.Since(start).Milliseconds()
			if res.Status != StatusUnknown {
				s.putCache(domain, res)
			}
			return res
		}
	}

	// Final DNS A/AAAA corroboration fallback (never blocks or stalls).
	if addrs, err := s.resolver.LookupHost(checkCtx, domain); err == nil && len(addrs) > 0 {
		res.Status = StatusTaken
		res.Source = "dns"
		res.Confidence = "dns"
		res.DNSRecords = addrs
	} else if checkCtx.Err() == nil {
		res.Status = StatusAvailable
		res.Source = "dns"
		res.Confidence = "dns"
	} else {
		res.Status = StatusUnknown
		res.ErrorMessage = "timeout"
	}

	res.LatencyMS = time.Since(start).Milliseconds()
	if res.Status != StatusUnknown {
		s.putCache(domain, res)
	}
	return res
}

// ScanBatch checks multiple domain jobs concurrently with panic protection and streams results.
func (s *Scanner) ScanBatch(ctx context.Context, jobs []struct{ Stem, TLD string }, emit func(Result)) {
	if len(jobs) == 0 {
		return
	}
	workers := s.maxWorkers
	if len(jobs) < workers {
		workers = len(jobs)
	}
	type indexedJob struct {
		idx  int
		Stem string
		TLD  string
	}
	ch := make(chan indexedJob)
	var wg sync.WaitGroup
	var emitMu sync.Mutex

	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			defer func() {
				_ = recover()
			}()
			for job := range ch {
				if ctx.Err() != nil {
					return
				}
				// Only fetch full RDAP metadata for top/exact items; rest use DNS-first fast-path.
				res := s.CheckBatchItem(ctx, job.Stem, job.TLD, job.idx == 0)
				if ctx.Err() != nil {
					return
				}
				emitMu.Lock()
				emit(res)
				emitMu.Unlock()
			}
		}()
	}

	go func() {
		defer close(ch)
		for idx, job := range jobs {
			select {
			case <-ctx.Done():
				return
			case ch <- indexedJob{idx: idx, Stem: job.Stem, TLD: job.TLD}:
			}
		}
	}()

	wg.Wait()
}

type rdapPayload struct {
	Events []struct {
		Action string `json:"eventAction"`
		Date   string `json:"eventDate"`
	} `json:"events"`
	Nameservers []struct {
		LDHName string `json:"ldhName"`
	} `json:"nameservers"`
	Entities []struct {
		Roles      []string `json:"roles"`
		VCardArray []any    `json:"vcardArray"`
	} `json:"entities"`
}

func (s *Scanner) checkRDAP(ctx context.Context, base, domain, stem, tld string) (Result, bool) {
	u, err := url.Parse(base)
	if err != nil {
		return Result{}, false
	}
	host := u.Host
	release, ok := s.acquireHost(ctx, host, 150*time.Millisecond)
	if !ok {
		return Result{}, false
	}
	defer release()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+domain, nil)
	if err != nil {
		return Result{}, false
	}
	req.Header.Set("Accept", "application/rdap+json, application/json")
	req.Header.Set("User-Agent", "SolisDomainFinder/1.0")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return Result{}, false
	}
	defer resp.Body.Close()

	// Trip polite circuit breaker immediately on 429/403/503 so we never trigger IP bans.
	if resp.StatusCode == http.StatusTooManyRequests ||
		resp.StatusCode == http.StatusForbidden ||
		resp.StatusCode == http.StatusServiceUnavailable {
		retryAfter := 60 * time.Second
		if raw := strings.TrimSpace(resp.Header.Get("Retry-After")); raw != "" {
			if secs, convErr := strconv.Atoi(raw); convErr == nil && secs > 0 {
				retryAfter = time.Duration(secs) * time.Second
			}
		}
		s.tripCooldown(host, retryAfter)
		return Result{}, false
	}

	res := Result{
		Domain:     domain,
		Stem:       stem,
		TLD:        tld,
		Source:     "rdap",
		Confidence: "registry",
	}

	if resp.StatusCode == http.StatusNotFound {
		res.Status = StatusAvailable
		return res, true
	}
	if resp.StatusCode == http.StatusOK {
		res.Status = StatusTaken
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 128*1024))
		var payload rdapPayload
		if json.Unmarshal(body, &payload) == nil {
			for _, ev := range payload.Events {
				switch ev.Action {
				case "registration":
					res.CreatedAt = ev.Date
				case "expiration":
					res.ExpiresAt = ev.Date
				}
			}
			for _, ns := range payload.Nameservers {
				if ns.LDHName != "" {
					res.Nameservers = append(res.Nameservers, strings.ToLower(ns.LDHName))
				}
			}
			res.Registrar = extractRDAPRegistrar(payload)
		}
		return res, true
	}
	return Result{}, false
}

func extractRDAPRegistrar(p rdapPayload) string {
	for _, ent := range p.Entities {
		isRegistrar := false
		for _, r := range ent.Roles {
			if r == "registrar" {
				isRegistrar = true
				break
			}
		}
		if !isRegistrar || len(ent.VCardArray) < 2 {
			continue
		}
		props, ok := ent.VCardArray[1].([]any)
		if !ok {
			continue
		}
		for _, prop := range props {
			arr, ok := prop.([]any)
			if !ok || len(arr) < 4 {
				continue
			}
			if key, ok := arr[0].(string); ok && key == "fn" {
				if val, ok := arr[3].(string); ok {
					return strings.TrimSpace(val)
				}
			}
		}
	}
	return ""
}

func (s *Scanner) lookupNS(ctx context.Context, domain string) []string {
	nsCtx, cancel := context.WithTimeout(ctx, 1800*time.Millisecond)
	defer cancel()
	records, err := s.resolver.LookupNS(nsCtx, domain)
	if err != nil || len(records) == 0 {
		return nil
	}
	out := make([]string, 0, len(records))
	for _, r := range records {
		out = append(out, strings.TrimSuffix(strings.ToLower(r.Host), "."))
	}
	return out
}

func (s *Scanner) checkWHOIS(ctx context.Context, server, domain string) (Status, string, bool) {
	release, ok := s.acquireHost(ctx, server, 320*time.Millisecond)
	if !ok {
		return StatusUnknown, "", false
	}
	defer release()

	dialer := &net.Dialer{Timeout: 2500 * time.Millisecond}
	conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(server, "43"))
	if err != nil {
		s.tripCooldown(server, 45*time.Second)
		return StatusUnknown, "", false
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(3 * time.Second))

	query := domain + "\r\n"
	if server == "whois.jprs.jp" {
		query = domain + "/e\r\n"
	} else if server == "whois.denic.de" {
		query = "-T dn,ace " + domain + "\r\n"
	}
	if _, err := fmt.Fprint(conn, query); err != nil {
		return StatusUnknown, "", false
	}

	var sb strings.Builder
	sc := bufio.NewScanner(io.LimitReader(conn, 64*1024))
	registrar := ""
	for sc.Scan() {
		line := sc.Text()
		sb.WriteString(line)
		sb.WriteByte('\n')
		lower := strings.ToLower(strings.TrimSpace(line))
		if registrar == "" && strings.HasPrefix(lower, "registrar:") {
			registrar = strings.TrimSpace(line[len("registrar:"):])
		}
	}
	body := strings.ToLower(sb.String())
	if body == "" {
		return StatusUnknown, "", false
	}

	// Detect WHOIS rate-limit banners and back off politely immediately.
	if strings.Contains(body, "rate limit") ||
		strings.Contains(body, "quota exceeded") ||
		strings.Contains(body, "too many requests") ||
		strings.Contains(body, "access denied") {
		s.tripCooldown(server, 90*time.Second)
		return StatusUnknown, "", false
	}

	freeSignals := []string{
		"no match for",
		"not found",
		"no entries found",
		"status: free",
		"is free",
		"status: available",
		"no data found",
		"domain not found",
		"no object found",
	}
	for _, sig := range freeSignals {
		if strings.Contains(body, sig) {
			return StatusAvailable, "", true
		}
	}

	takenSignals := []string{
		"domain name:",
		"registrar:",
		"name server:",
		"nserver:",
		"status: connect",
		"status: active",
		"creation date:",
		"registered on:",
	}
	for _, sig := range takenSignals {
		if strings.Contains(body, sig) {
			return StatusTaken, registrar, true
		}
	}
	return StatusUnknown, "", false
}

func (s *Scanner) getCache(domain string) (Result, bool) {
	s.cacheMu.RLock()
	entry, ok := s.cache[domain]
	s.cacheMu.RUnlock()
	if !ok || time.Now().After(entry.expiresAt) {
		return Result{}, false
	}
	return entry.res, true
}

func (s *Scanner) putCache(domain string, res Result) {
	s.cacheMu.Lock()
	if len(s.cache) > 4096 {
		s.cache = make(map[string]cacheEntry, 1024)
	}
	s.cache[domain] = cacheEntry{
		res:       res,
		expiresAt: time.Now().Add(s.cacheTTL),
	}
	s.cacheMu.Unlock()
}
