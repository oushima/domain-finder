package suggest

import (
	"math"
	"sort"
	"strings"

	"github.com/oushima/solaris-domain-name-search/backend/internal/patterns"
)

// Candidate represents a generated domain stem ready to be scanned.
type Candidate struct {
	Stem         string   `json:"stem"`
	IsSingleWord bool     `json:"isSingleWord"`
	IsExact      bool     `json:"isExact"`
	Relation     string   `json:"relation"` // exact, tone, visual, hack, pattern
	Vibe         string   `json:"vibe"`
	MatchHint    string   `json:"matchHint,omitempty"`
	Tags         []string `json:"tags,omitempty"`
}

// TLDInfo describes a supported extension with transparent at-cost wholesale reference pricing.
type TLDInfo struct {
	Ext            string  `json:"ext"`
	Category       string  `json:"category"` // popular, tech, creative, country, short
	WholesaleUSD   float64 `json:"wholesaleUsd"`
	RenewalUSD     float64 `json:"renewalUsd"`
	PrestigeWeight int     `json:"prestigeWeight"`
}

// SupportedTLDs mirrors Cloudflare Registrar's transparent at-cost wholesale pricing catalog.
var SupportedTLDs = []TLDInfo{
	{Ext: "com", Category: "popular", WholesaleUSD: 10.44, RenewalUSD: 10.44, PrestigeWeight: 26},
	{Ext: "ai", Category: "tech", WholesaleUSD: 70.00, RenewalUSD: 70.00, PrestigeWeight: 22},
	{Ext: "io", Category: "tech", WholesaleUSD: 45.00, RenewalUSD: 45.00, PrestigeWeight: 21},
	{Ext: "dev", Category: "tech", WholesaleUSD: 14.00, RenewalUSD: 14.00, PrestigeWeight: 20},
	{Ext: "app", Category: "tech", WholesaleUSD: 14.00, RenewalUSD: 14.00, PrestigeWeight: 20},
	{Ext: "co", Category: "short", WholesaleUSD: 24.00, RenewalUSD: 24.00, PrestigeWeight: 19},
	{Ext: "net", Category: "popular", WholesaleUSD: 11.86, RenewalUSD: 11.86, PrestigeWeight: 17},
	{Ext: "org", Category: "popular", WholesaleUSD: 10.11, RenewalUSD: 10.11, PrestigeWeight: 18},
	{Ext: "nl", Category: "country", WholesaleUSD: 6.50, RenewalUSD: 6.50, PrestigeWeight: 18},
	{Ext: "jp", Category: "country", WholesaleUSD: 28.00, RenewalUSD: 28.00, PrestigeWeight: 18},
	{Ext: "so", Category: "short", WholesaleUSD: 45.00, RenewalUSD: 45.00, PrestigeWeight: 16},
	{Ext: "sh", Category: "tech", WholesaleUSD: 35.00, RenewalUSD: 35.00, PrestigeWeight: 15},
	{Ext: "gg", Category: "short", WholesaleUSD: 52.00, RenewalUSD: 52.00, PrestigeWeight: 15},
	{Ext: "me", Category: "short", WholesaleUSD: 15.00, RenewalUSD: 15.00, PrestigeWeight: 15},
	{Ext: "to", Category: "short", WholesaleUSD: 38.00, RenewalUSD: 38.00, PrestigeWeight: 14},
	{Ext: "studio", Category: "creative", WholesaleUSD: 24.00, RenewalUSD: 24.00, PrestigeWeight: 15},
	{Ext: "design", Category: "creative", WholesaleUSD: 42.00, RenewalUSD: 42.00, PrestigeWeight: 15},
	{Ext: "cloud", Category: "tech", WholesaleUSD: 19.00, RenewalUSD: 19.00, PrestigeWeight: 14},
	{Ext: "page", Category: "creative", WholesaleUSD: 10.00, RenewalUSD: 10.00, PrestigeWeight: 14},
	{Ext: "xyz", Category: "popular", WholesaleUSD: 10.44, RenewalUSD: 10.44, PrestigeWeight: 12},
	{Ext: "tech", Category: "tech", WholesaleUSD: 44.00, RenewalUSD: 44.00, PrestigeWeight: 13},
	{Ext: "uk", Category: "country", WholesaleUSD: 6.80, RenewalUSD: 6.80, PrestigeWeight: 16},
	{Ext: "de", Category: "country", WholesaleUSD: 6.20, RenewalUSD: 6.20, PrestigeWeight: 16},
	{Ext: "eu", Category: "country", WholesaleUSD: 6.00, RenewalUSD: 6.00, PrestigeWeight: 14},
}

type lexiconEntry struct {
	Word string
	Vibe string
}

var lexicon = []lexiconEntry{
	// Solar / Warm
	{"solis", "solar"}, {"solara", "solar"}, {"helios", "solar"}, {"amber", "solar"}, {"ember", "solar"},
	{"lumen", "solar"}, {"aurelia", "solar"}, {"radiant", "solar"}, {"zenith", "solar"}, {"dawn", "solar"},
	{"halcyon", "solar"}, {"ochre", "solar"}, {"sienna", "solar"}, {"corona", "solar"}, {"solstice", "solar"},
	{"sunlit", "solar"}, {"flare", "solar"}, {"gleam", "solar"}, {"glow", "solar"}, {"hearth", "solar"},
	{"prism", "solar"}, {"spark", "solar"}, {"ray", "solar"}, {"beacon", "solar"}, {"aura", "solar"},
	{"calor", "solar"}, {"saffron", "solar"}, {"terracotta", "solar"}, {"marigold", "solar"}, {"topaz", "solar"},
	{"aurora", "solar"}, {"vermilion", "solar"}, {"cinder", "solar"}, {"kindle", "solar"}, {"bliss", "solar"},
	// Minimal / Crisp
	{"forma", "minimal"}, {"claro", "minimal"}, {"linea", "minimal"}, {"plain", "minimal"}, {"pure", "minimal"},
	{"verso", "minimal"}, {"folio", "minimal"}, {"mono", "minimal"}, {"still", "minimal"}, {"slate", "minimal"},
	{"nori", "minimal"}, {"kanso", "minimal"}, {"sora", "minimal"}, {"mira", "minimal"}, {"albus", "minimal"},
	{"breve", "minimal"}, {"clean", "minimal"}, {"crisp", "minimal"}, {"lucid", "minimal"}, {"poise", "minimal"},
	{"serif", "minimal"}, {"frame", "minimal"}, {"grid", "minimal"}, {"ratio", "minimal"}, {"axis", "minimal"},
	{"verge", "minimal"}, {"trace", "minimal"}, {"grain", "minimal"}, {"tone", "minimal"}, {"hue", "minimal"},
	// Tech / Fast
	{"velox", "tech"}, {"kinetic", "tech"}, {"pulse", "tech"}, {"flux", "tech"}, {"nova", "tech"},
	{"kestrel", "tech"}, {"vector", "tech"}, {"cipher", "tech"}, {"orbit", "tech"}, {"quanta", "tech"},
	{"vertex", "tech"}, {"stratum", "tech"}, {"relay", "tech"}, {"kernel", "tech"}, {"matrix", "tech"},
	{"syntax", "tech"}, {"tensor", "tech"}, {"signal", "tech"}, {"meridian", "tech"}, {"aphelion", "tech"},
	{"cobalt", "tech"}, {"photon", "tech"}, {"lattice", "tech"}, {"nexus", "tech"}, {"vortex", "tech"},
	{"helix", "tech"}, {"arc", "tech"}, {"drift", "tech"}, {"shift", "tech"}, {"glide", "tech"},
	// Nature / Calm
	{"moss", "nature"}, {"tide", "nature"}, {"cove", "nature"}, {"breeze", "nature"}, {"grove", "nature"},
	{"mist", "nature"}, {"fern", "nature"}, {"vale", "nature"}, {"fjord", "nature"}, {"cedar", "nature"},
	{"willow", "nature"}, {"birch", "nature"}, {"dune", "nature"}, {"harbor", "nature"}, {"meadow", "nature"},
	{"brook", "nature"}, {"glade", "nature"}, {"pebble", "nature"}, {"coral", "nature"}, {"zephyr", "nature"},
	{"linden", "nature"}, {"alder", "nature"}, {"aspen", "nature"}, {"lagoon", "nature"}, {"canopy", "nature"},
	// Craft / Studio
	{"atelier", "craft"}, {"loom", "craft"}, {"kiln", "craft"}, {"foundry", "craft"}, {"mint", "craft"},
	{"press", "craft"}, {"anvil", "craft"}, {"chisel", "craft"}, {"draft", "craft"}, {"sketch", "craft"},
	{"guild", "craft"}, {"studio", "craft"}, {"craft", "craft"}, {"forge", "craft"}, {"lathe", "craft"},
	{"vellum", "craft"}, {"canvas", "craft"}, {"palette", "craft"}, {"plinth", "craft"}, {"marble", "craft"},
	{"patina", "craft"}, {"etch", "craft"}, {"bind", "craft"}, {"weave", "craft"}, {"carve", "craft"},
	// Playful / Modern
	{"pogo", "playful"}, {"zest", "playful"}, {"fizz", "playful"}, {"mirth", "playful"}, {"whim", "playful"},
	{"quirk", "playful"}, {"pip", "playful"}, {"boon", "playful"}, {"jolly", "playful"}, {"kooky", "playful"},
	{"brio", "playful"}, {"spry", "playful"}, {"peppy", "playful"}, {"snappy", "playful"}, {"zing", "playful"},
	{"mojo", "playful"}, {"plume", "playful"}, {"sparkle", "playful"}, {"doodle", "playful"}, {"nudge", "playful"},
	{"tango", "playful"}, {"tempo", "playful"}, {"vibe", "playful"}, {"ripple", "playful"}, {"bloom", "playful"},
	// Japanese Romaji
	{"kanso", "japanese"}, {"sora", "japanese"}, {"hikari", "japanese"}, {"kumo", "japanese"}, {"kaze", "japanese"},
	{"mori", "japanese"}, {"hoshi", "japanese"}, {"akari", "japanese"}, {"yume", "japanese"}, {"haru", "japanese"},
	{"tsuki", "japanese"}, {"nami", "japanese"}, {"kaede", "japanese"}, {"mirai", "japanese"}, {"kibo", "japanese"},
	{"taki", "japanese"}, {"enishi", "japanese"}, {"shizuku", "japanese"}, {"komorebi", "japanese"}, {"nori", "japanese"},
	{"hinata", "japanese"}, {"kohaku", "japanese"}, {"asahi", "japanese"}, {"kokoro", "japanese"}, {"sakura", "japanese"},
	{"hotaru", "japanese"}, {"suisei", "japanese"}, {"nagisa", "japanese"}, {"minato", "japanese"}, {"aoi", "japanese"},
	// Dutch Words
	{"licht", "dutch"}, {"zon", "dutch"}, {"gloed", "dutch"}, {"vonk", "dutch"}, {"helder", "dutch"},
	{"puur", "dutch"}, {"rust", "dutch"}, {"wind", "dutch"}, {"golf", "dutch"}, {"duin", "dutch"},
	{"veld", "dutch"}, {"bron", "dutch"}, {"kern", "dutch"}, {"vlucht", "dutch"}, {"glans", "dutch"},
	{"spoor", "dutch"}, {"klank", "dutch"}, {"beeld", "dutch"}, {"vorm", "dutch"}, {"stijl", "dutch"},
	{"kracht", "dutch"}, {"bloei", "dutch"}, {"zomer", "dutch"}, {"kust", "dutch"}, {"haven", "dutch"},
	{"kader", "dutch"}, {"lijn", "dutch"}, {"ster", "dutch"}, {"droom", "dutch"}, {"straal", "dutch"},
	// Combined Cross-Language Fusion
	{"solisora", "blend"}, {"lumikaze", "blend"}, {"zonlumen", "blend"}, {"kansoflux", "blend"}, {"glansnova", "blend"},
	{"miraveld", "blend"}, {"hikariloom", "blend"}, {"vonkora", "blend"}, {"soralicht", "blend"}, {"heldersol", "blend"},
	{"akarinova", "blend"}, {"duinprism", "blend"}, {"moriwave", "blend"}, {"kibocraft", "blend"}, {"harupulse", "blend"},
}

var vibeKeywords = map[string][]string{
	"solar":    {"sun", "sol", "warm", "gold", "amber", "fire", "light", "bright", "glow", "heat", "day", "orange", "dawn", "rad", "lum"},
	"minimal":  {"clean", "pure", "simple", "min", "mono", "calm", "clear", "flat", "line", "grid", "white", "quiet", "zen"},
	"tech":     {"fast", "ai", "dev", "code", "data", "net", "cloud", "sync", "flow", "app", "api", "byte", "bit", "speed", "run", "hyper", "quant"},
	"nature":   {"leaf", "tree", "sea", "wave", "wind", "earth", "green", "water", "rain", "forest", "river", "sky", "stone", "eco"},
	"craft":    {"art", "make", "build", "design", "studio", "work", "lab", "hand", "wood", "paper", "ink", "brand", "type", "print"},
	"playful":  {"fun", "pop", "joy", "play", "happy", "chat", "ping", "social", "party", "spark", "sweet", "fresh", "cool"},
	"japanese": {"kanso", "sora", "mori", "kaze", "hikari", "yume", "japan", "tokyo", "zen", "nami"},
	"dutch":    {"licht", "zon", "gloed", "vonk", "puur", "dutch", "helder", "glans", "vorm", "rust", "duin"},
	"blend":    {"fusion", "mix", "blend", "hybrid", "cross", "global"},
}

var softSuffixes = []string{"a", "o", "i", "is", "ia", "en", "ly", "fy", "io", "er", "on", "ix"}
var compoundPrefixes = []string{"get", "use", "try", "go", "hey", "my", "on", "with"}
var compoundSuffixes = []string{"hq", "lab", "labs", "app", "hub", "kit", "base", "flow", "works", "co"}

// InferVibe guesses the tonal cluster closest to a search query.
func InferVibe(query string) string {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		return "solar"
	}
	for _, entry := range lexicon {
		if entry.Word == q {
			return entry.Vibe
		}
	}
	for vibe, keys := range vibeKeywords {
		for _, k := range keys {
			if strings.Contains(q, k) {
				return vibe
			}
		}
	}
	return "solar"
}

// GenerateCandidates produces deduplicated domain stems for a query, optional vibe, and pattern rules.
func GenerateCandidates(query string, vibe string, rules patterns.Rules, limit int) []Candidate {
	if limit <= 0 {
		limit = 36
	}
	seen := make(map[string]struct{}, limit*2)
	out := make([]Candidate, 0, limit)

	add := func(c Candidate) {
		if len(out) >= limit {
			return
		}
		stem := patterns.SanitizeStem(c.Stem)
		if stem == "" {
			return
		}
		if _, exists := seen[stem]; exists {
			return
		}
		if !patterns.Matches(stem, rules, c.IsSingleWord) {
			return
		}
		seen[stem] = struct{}{}
		c.Stem = stem
		out = append(out, c)
	}

	rawTokens := splitBulkInput(query)
	activeVibe := strings.ToLower(strings.TrimSpace(vibe))

	// 1. Exact query / bulk inputs
	for _, tok := range rawTokens {
		stem := patterns.SanitizeStem(tok)
		if stem == "" {
			continue
		}
		if activeVibe == "" {
			activeVibe = InferVibe(stem)
		}
		isSingle := !strings.Contains(stem, "-") && !strings.Contains(tok, " ")
		add(Candidate{
			Stem:         stem,
			IsSingleWord: isSingle,
			IsExact:      true,
			Relation:     "exact",
			Vibe:         activeVibe,
		})
	}

	if activeVibe == "" {
		activeVibe = "solar"
	}

	// 2. If single query, generate visual/phonetic twins & tone alternatives (skipped when RealWordsOnly is active)
	if len(rawTokens) == 1 && !rules.RealWordsOnly {
		base := patterns.SanitizeStem(rawTokens[0])
		if base != "" {
			// Single-word phonetic / visual morphs
			root := trimTrailingVowel(base)
			for _, suf := range softSuffixes {
				cand := root + suf
				if cand != base && len(cand) >= 3 && len(cand) <= 14 {
					add(Candidate{
						Stem:         cand,
						IsSingleWord: true,
						Relation:     "visual",
						Vibe:         activeVibe,
						MatchHint:    base,
					})
				}
			}

			// Visual twin vowel swaps (e.g. solis -> solas, salis)
			for _, twin := range visualTwins(base) {
				add(Candidate{
					Stem:         twin,
					IsSingleWord: !strings.Contains(twin, "-"),
					Relation:     "visual",
					Vibe:         activeVibe,
					MatchHint:    base,
				})
			}

			// Compound expansions ONLY if SingleWordOnly is false
			if !rules.SingleWordOnly {
				for _, pre := range compoundPrefixes {
					add(Candidate{
						Stem:         pre + base,
						IsSingleWord: false,
						Relation:     "hack",
						Vibe:         activeVibe,
						MatchHint:    base,
					})
				}
				for _, suf := range compoundSuffixes {
					add(Candidate{
						Stem:         base + suf,
						IsSingleWord: false,
						Relation:     "hack",
						Vibe:         activeVibe,
						MatchHint:    base,
					})
				}
			}
		}
	}

	// 3. Curated lexicon matching vibe first, then all lexicon words matching pattern rules
	for _, entry := range lexicon {
		if entry.Vibe == activeVibe {
			add(Candidate{
				Stem:         entry.Word,
				IsSingleWord: true,
				Relation:     "tone",
				Vibe:         entry.Vibe,
			})
		}
	}
	for _, entry := range lexicon {
		if entry.Vibe != activeVibe {
			rel := "tone"
			if len(rawTokens) == 0 {
				rel = "pattern"
			}
			add(Candidate{
				Stem:         entry.Word,
				IsSingleWord: true,
				Relation:     rel,
				Vibe:         entry.Vibe,
			})
		}
	}

	// 4. Synthetic pronounceable single-word generator if pattern rules are tight and RealWordsOnly is off
	if !rules.RealWordsOnly && len(out) < limit && rules.HasActiveConstraints() {
		for _, synth := range synthesizeFromRules(rules, limit-len(out)) {
			add(Candidate{
				Stem:         synth,
				IsSingleWord: true,
				Relation:     "pattern",
				Vibe:         activeVibe,
			})
		}
	}

	return out
}

// Score computes a 0–100 brandability & relevance score along with structured reason codes.
func Score(c Candidate, tld string, query string) (int, []string) {
	score := 42
	reasons := make([]string, 0, 4)

	l := len(c.Stem)
	switch {
	case l >= 3 && l <= 5:
		score += 22
		reasons = append(reasons, "ultra_short")
	case l >= 6 && l <= 8:
		score += 16
		reasons = append(reasons, "short")
	case l >= 9 && l <= 11:
		score += 8
	default:
		score -= int(math.Min(18, float64(max(0, l-11)*2)))
	}

	if c.IsSingleWord {
		score += 12
		reasons = append(reasons, "single_word")
	}

	if patterns.IsPronounceable(c.Stem) && !strings.Contains(c.Stem, "-") {
		score += 10
		reasons = append(reasons, "pronounceable")
	}

	if c.IsExact {
		score += 16
		reasons = append(reasons, "exact_match")
	} else if c.Relation == "tone" {
		score += 8
		reasons = append(reasons, "similar_tone")
	} else if c.Relation == "visual" {
		score += 7
		reasons = append(reasons, "visual_twin")
	}

	for _, info := range SupportedTLDs {
		if info.Ext == tld {
			score += info.PrestigeWeight / 2
			if info.PrestigeWeight >= 20 {
				reasons = append(reasons, "premium_tld")
			}
			break
		}
	}

	q := patterns.SanitizeStem(query)
	if q != "" && !c.IsExact && strings.HasPrefix(c.Stem, q[:min(3, len(q))]) {
		score += 4
	}

	if score > 99 {
		score = 99
	}
	if score < 15 {
		score = 15
	}
	return score, reasons
}

func splitBulkInput(raw string) []string {
	parts := strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == '\n' || r == ';'
	})
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		trimmed := strings.TrimSpace(p)
		if trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}

func trimTrailingVowel(s string) string {
	if len(s) <= 3 {
		return s
	}
	last := s[len(s)-1]
	if patterns.IsVowel(last) {
		return s[:len(s)-1]
	}
	return s
}

func visualTwins(base string) []string {
	if len(base) < 3 {
		return nil
	}
	swaps := map[byte][]byte{
		'a': {'o', 'e', 'i'},
		'e': {'a', 'i'},
		'i': {'a', 'o', 'y'},
		'o': {'a', 'u'},
		'u': {'o', 'a'},
		'c': {'k'},
		'k': {'c'},
		's': {'z'},
	}
	out := make([]string, 0, 6)
	bytes := []byte(base)
	for i := len(bytes) - 1; i >= 1 && len(out) < 6; i-- {
		alts, ok := swaps[bytes[i]]
		if !ok {
			continue
		}
		for _, alt := range alts {
			cp := append([]byte(nil), bytes...)
			cp[i] = alt
			cand := string(cp)
			if cand != base && patterns.IsPronounceable(cand) {
				out = append(out, cand)
				if len(out) >= 6 {
					break
				}
			}
		}
	}
	return out
}

func synthesizeFromRules(rules patterns.Rules, needed int) []string {
	if needed <= 0 {
		return nil
	}
	onsets := []string{"s", "l", "m", "n", "r", "v", "k", "t", "c", "f", "h", "p", "b", "d", "z", "sol", "lum", "vel", "nor", "aur"}
	middles := []string{"a", "e", "i", "o", "u", "ar", "el", "or", "an", "in", "ol", "ra", "la", "ri", "lo"}
	codas := []string{"", "a", "o", "i", "n", "s", "r", "l", "x", "is", "en", "ia", "ly", "io"}

	prefix := strings.ToLower(strings.TrimSpace(rules.StartsWith))
	suffix := strings.ToLower(strings.TrimSpace(rules.EndsWith))
	contains := ""
	if len(rules.Contains) > 0 {
		contains = strings.ToLower(strings.TrimSpace(rules.Contains[0]))
	}

	found := make([]string, 0, needed)
	seen := map[string]struct{}{}
	try := func(w string) {
		if len(found) >= needed {
			return
		}
		if _, ok := seen[w]; ok {
			return
		}
		if patterns.Matches(w, rules, true) && patterns.IsPronounceable(w) {
			seen[w] = struct{}{}
			found = append(found, w)
		}
	}

	starts := onsets
	if prefix != "" {
		starts = []string{prefix}
	}
	ends := codas
	if suffix != "" {
		ends = []string{suffix}
	}

	for _, a := range starts {
		for _, b := range middles {
			for _, c := range ends {
				if contains != "" {
					try(a + contains + c)
					try(a + b + contains + c)
					try(contains + b + c)
				}
				try(a + b + c)
				if len(found) >= needed {
					sort.Strings(found)
					return found
				}
			}
		}
	}
	return found
}
