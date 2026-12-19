package scanner

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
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
	Source       string   `json:"source"` // rdap, whois, dns, cache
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

// Scanner performs bounded-concurrency, multi-layer domain availability checks
// using authoritative RDAP, direct WHOIS, and DNS NS/SOA corroboration.
type Scanner struct {
	httpClient *http.Client
	resolver   *net.Resolver
	cacheMu    sync.RWMutex
	cache      map[string]cacheEntry
	cacheTTL   time.Duration
	maxWorkers int
}

// New creates a Scanner with safe production timeouts and bounded concurrency.
func New() *Scanner {
	return &Scanner{
		httpClient: &http.Client{
			Timeout: 4 * time.Second,
			Transport: &http.Transport{
				MaxIdleConns:        64,
				MaxIdleConnsPerHost: 12,
				IdleConnTimeout:     30 * time.Second,
			},
		},
		resolver: &net.Resolver{
			PreferGo: true,
		},
		cache:      make(map[string]cacheEntry, 512),
		cacheTTL:   5 * time.Minute,
		maxWorkers: 12,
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

// Check verifies a single domain with strict context timeouts and caching.
func (s *Scanner) Check(ctx context.Context, stem, tld string) Result {
	stem = strings.ToLower(strings.TrimSpace(stem))
	tld = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(tld), "."))
	domain := stem + "." + tld

	if cached, ok := s.getCache(domain); ok {
		cached.Source = cached.Source + "+cache"
		return cached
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

	// Step 1: Run authoritative RDAP and fast DNS NS lookup concurrently so slow RDAP never stalls taken domains.
	if rdapBase, ok := rdapServers[tld]; ok {
		type rdapOutcome struct {
			res Result
			ok  bool
		}
		rdapCh := make(chan rdapOutcome, 1)
		nsCh := make(chan []string, 1)

		go func() {
			r, ok := s.checkRDAP(checkCtx, rdapBase, domain, stem, tld)
			rdapCh <- rdapOutcome{res: r, ok: ok}
		}()
		go func() {
			nsCh <- s.lookupNS(checkCtx, domain)
		}()

		var rdapOut rdapOutcome
		var ns []string
		gotRDAP, gotNS := false, false
		graceTimer := time.NewTimer(1600 * time.Millisecond)
		defer graceTimer.Stop()

		for !(gotRDAP && gotNS) {
			select {
			case rdapOut = <-rdapCh:
				gotRDAP = true
			case ns = <-nsCh:
				gotNS = true
				if len(ns) > 0 && !gotRDAP {
					// Give RDAP a brief window for registrar/expiry metadata, then return taken promptly.
					graceTimer.Reset(650 * time.Millisecond)
				}
			case <-graceTimer.C:
				if gotNS && len(ns) > 0 {
					res.Status = StatusTaken
					res.Source = "dns"
					res.Confidence = "dns"
					res.Nameservers = ns
					res.LatencyMS = time.Since(start).Milliseconds()
					s.putCache(domain, res)
					return res
				}
			case <-checkCtx.Done():
				gotRDAP, gotNS = true, true
			}
		}

		if rdapOut.ok {
			res = rdapOut.res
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
		if len(ns) > 0 {
			res.Status = StatusTaken
			res.Source = "dns"
			res.Confidence = "dns"
			res.Nameservers = ns
			res.LatencyMS = time.Since(start).Milliseconds()
			s.putCache(domain, res)
			return res
		}
	}

	// Step 2: Fast DNS NS/A check (immediate positive detection for active domains).
	if ns := s.lookupNS(checkCtx, domain); len(ns) > 0 {
		res.Status = StatusTaken
		res.Source = "dns"
		res.Confidence = "dns"
		res.Nameservers = ns
		res.LatencyMS = time.Since(start).Milliseconds()
		s.putCache(domain, res)
		return res
	}

	// Step 3: Direct TCP WHOIS check for TLDs without RDAP (e.g., .jp, .de, .eu, .gg, .so, .to).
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

	// Step 4: Fallback DNS A/AAAA resolution.
	if addrs, err := s.resolver.LookupHost(checkCtx, domain); err == nil && len(addrs) > 0 {
		res.Status = StatusTaken
		res.Source = "dns"
		res.Confidence = "dns"
		res.DNSRecords = addrs
	} else if checkCtx.Err() == nil {
		// NXDOMAIN without NS/WHOIS record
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
	ch := make(chan struct{ Stem, TLD string })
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
				res := s.Check(ctx, job.Stem, job.TLD)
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
		for _, job := range jobs {
			select {
			case <-ctx.Done():
				return
			case ch <- job:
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
	dialer := &net.Dialer{Timeout: 2500 * time.Millisecond}
	conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(server, "43"))
	if err != nil {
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
	if len(s.cache) > 2048 {
		s.cache = make(map[string]cacheEntry, 512)
	}
	s.cache[domain] = cacheEntry{
		res:       res,
		expiresAt: time.Now().Add(s.cacheTTL),
	}
	s.cacheMu.Unlock()
}
