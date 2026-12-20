package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/oushima/solaris-domain-name-search/backend/internal/patterns"
	"github.com/oushima/solaris-domain-name-search/backend/internal/scanner"
	"github.com/oushima/solaris-domain-name-search/backend/internal/suggest"
)

type scanRequest struct {
	Query string         `json:"query"`
	TLDs  []string       `json:"tlds"`
	Vibe  string         `json:"vibe"`
	Rules patterns.Rules `json:"rules"`
	Limit int            `json:"limit"`
}

type enrichedResult struct {
	scanner.Result
	Score        int      `json:"score"`
	Reasons      []string `json:"reasons"`
	IsSingleWord bool     `json:"isSingleWord"`
	IsExact      bool     `json:"isExact"`
	Relation     string   `json:"relation"`
	Vibe         string   `json:"vibe"`
	MatchHint    string   `json:"matchHint,omitempty"`
	WholesaleUSD float64  `json:"wholesaleUsd"`
	RenewalUSD   float64  `json:"renewalUsd"`
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	sc := scanner.New()
	tldPricing := make(map[string]suggest.TLDInfo, len(suggest.SupportedTLDs))
	for _, t := range suggest.SupportedTLDs {
		tldPricing[t.Ext] = t
	}

	mux := http.NewServeMux()

	mux.HandleFunc("/api/health", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"status":       "ok",
			"engine":       "go-scanner",
			"capabilities": []string{"rdap", "whois", "dns"},
		})
	})

	mux.HandleFunc("/api/tlds", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, suggest.SupportedTLDs)
	})

	mux.HandleFunc("/api/inspect", func(w http.ResponseWriter, r *http.Request) {
		raw := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("domain")))
		parts := strings.SplitN(raw, ".", 2)
		if len(parts) != 2 || !patterns.IsValidLabel(parts[0]) || parts[1] == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid domain"})
			return
		}
		res := sc.Check(r.Context(), parts[0], parts[1])
		writeJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("/api/scan", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 64*1024)
		var req scanRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
			return
		}

		tlds := sanitizeTLDs(req.TLDs)
		if len(tlds) == 0 {
			tlds = []string{"com", "dev", "io", "ai", "app", "co"}
		}
		limit := req.Limit
		if limit <= 0 || limit > 48 {
			limit = 24
		}

		candidates := suggest.GenerateCandidates(req.Query, req.Vibe, req.Rules, limit)
		candByStem := make(map[string]suggest.Candidate, len(candidates))
		jobs := make([]struct{ Stem, TLD string }, 0, len(candidates)*len(tlds))

		for _, c := range candidates {
			candByStem[c.Stem] = c
			maxTLDsForCand := len(tlds)
			if !c.IsExact && maxTLDsForCand > 3 {
				maxTLDsForCand = 3
			}
			for i := 0; i < maxTLDsForCand; i++ {
				jobs = append(jobs, struct{ Stem, TLD string }{Stem: c.Stem, TLD: tlds[i]})
			}
		}

		// Stream Server-Sent Events when requested so UI updates live with zero waiting.
		if strings.Contains(r.Header.Get("Accept"), "text/event-stream") {
			w.Header().Set("Content-Type", "text/event-stream")
			w.Header().Set("Cache-Control", "no-cache")
			w.Header().Set("Connection", "keep-alive")
			flusher, ok := w.(http.Flusher)
			if !ok {
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "streaming unsupported"})
				return
			}

			metaBytes, _ := json.Marshal(map[string]any{"total": len(jobs), "tlds": tlds})
			fmt.Fprintf(w, "event: meta\ndata: %s\n\n", metaBytes)
			flusher.Flush()

			sc.ScanBatch(r.Context(), jobs, func(res scanner.Result) {
				enriched := enrich(res, candByStem[res.Stem], tldPricing[res.TLD], req.Query)
				b, _ := json.Marshal(enriched)
				fmt.Fprintf(w, "event: result\ndata: %s\n\n", b)
				flusher.Flush()
			})

			fmt.Fprintf(w, "event: done\ndata: {}\n\n")
			flusher.Flush()
			return
		}

		results := make([]enrichedResult, 0, len(jobs))
		sc.ScanBatch(r.Context(), jobs, func(res scanner.Result) {
			results = append(results, enrich(res, candByStem[res.Stem], tldPricing[res.TLD], req.Query))
		})
		writeJSON(w, http.StatusOK, map[string]any{
			"total":   len(results),
			"results": results,
		})
	})

	server := &http.Server{
		Addr:              "127.0.0.1:" + port,
		Handler:           corsMiddleware(mux),
		ReadHeaderTimeout: 5 * time.Second,
	}

	go func() {
		log.Printf("Solis Go scanner listening on http://127.0.0.1:%s", port)
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = server.Shutdown(ctx)
}

func enrich(res scanner.Result, c suggest.Candidate, pricing suggest.TLDInfo, query string) enrichedResult {
	score, reasons := suggest.Score(c, res.TLD, query)
	if pricing.WholesaleUSD == 0 {
		pricing.WholesaleUSD = 14.00
		pricing.RenewalUSD = 14.00
	}
	return enrichedResult{
		Result:       res,
		Score:        score,
		Reasons:      reasons,
		IsSingleWord: c.IsSingleWord,
		IsExact:      c.IsExact,
		Relation:     c.Relation,
		Vibe:         c.Vibe,
		MatchHint:    c.MatchHint,
		WholesaleUSD: pricing.WholesaleUSD,
		RenewalUSD:   pricing.RenewalUSD,
	}
}

func sanitizeTLDs(raw []string) []string {
	seen := map[string]struct{}{}
	out := make([]string, 0, len(raw))
	for _, t := range raw {
		clean := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(t), "."))
		if clean == "" || len(clean) > 24 || strings.ContainsAny(clean, " /\\.") {
			continue
		}
		if _, ok := seen[clean]; ok {
			continue
		}
		seen[clean] = struct{}{}
		out = append(out, clean)
	}
	return out
}

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Accept")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
