package patterns

import (
	"regexp"
	"strings"
)

// PositionRule pins specific letter(s) to an exact character position in the domain stem.
// Positive Index is 1-based from the start (1 = 1st letter, 2 = 2nd letter, ...).
// Negative Index counts from the end (-1 = last letter, -2 = 2nd-to-last letter, ...).
type PositionRule struct {
	Index int    `json:"index"`
	Value string `json:"value"`
}

// Rules represents combinable constraints on a domain stem (excluding the TLD).
type Rules struct {
	Contains          []string       `json:"contains,omitempty"`
	Excludes          []string       `json:"excludes,omitempty"`
	StartsWith        string         `json:"startsWith,omitempty"`
	EndsWith          string         `json:"endsWith,omitempty"`
	Positions         []PositionRule `json:"positions,omitempty"`
	MinLength         int            `json:"minLength,omitempty"`
	MaxLength         int            `json:"maxLength,omitempty"`
	SingleWordOnly    bool           `json:"singleWordOnly,omitempty"`
	RealWordsOnly     bool           `json:"realWordsOnly,omitempty"`
	DNAMatch          bool           `json:"dnaMatch,omitempty"`
	LettersOnly       bool           `json:"lettersOnly,omitempty"`
	PronounceableOnly bool           `json:"pronounceableOnly,omitempty"`
	Wildcard          string         `json:"wildcard,omitempty"`
}

var (
	nonLabelChars = regexp.MustCompile(`[^a-z0-9-]`)
	multiHyphen   = regexp.MustCompile(`-{2,}`)
	lettersOnlyRe = regexp.MustCompile(`^[a-z]+$`)
	validLabelRe  = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`)
)

// SanitizeStem normalizes raw user input into a valid DNS label stem.
func SanitizeStem(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	if idx := strings.IndexByte(s, '.'); idx > 0 {
		s = s[:idx]
	}
	s = strings.ReplaceAll(s, " ", "-")
	s = nonLabelChars.ReplaceAllString(s, "")
	s = multiHyphen.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	if len(s) > 63 {
		s = strings.TrimRight(s[:63], "-")
	}
	return s
}

// IsValidLabel checks RFC 1035/1123 validity for a domain label.
func IsValidLabel(stem string) bool {
	if len(stem) == 0 || len(stem) > 63 {
		return false
	}
	return validLabelRe.MatchString(stem)
}

// IsVowel returns true for English vowels (including y as a soft vowel helper).
func IsVowel(b byte) bool {
	switch b {
	case 'a', 'e', 'i', 'o', 'u', 'y':
		return true
	default:
		return false
	}
}

// IsPronounceable evaluates whether a stem has natural syllable rhythm without harsh clusters.
func IsPronounceable(stem string) bool {
	if len(stem) < 2 {
		return len(stem) == 1
	}
	vowels := 0
	consecV := 0
	consecC := 0
	for i := 0; i < len(stem); i++ {
		c := stem[i]
		if c < 'a' || c > 'z' {
			continue
		}
		if IsVowel(c) {
			vowels++
			consecV++
			consecC = 0
			if consecV >= 4 {
				return false
			}
		} else {
			consecC++
			consecV = 0
			if consecC >= 4 {
				return false
			}
		}
	}
	return vowels > 0
}

// HasActiveConstraints reports whether any pattern filter rule is active.
func (r Rules) HasActiveConstraints() bool {
	return len(r.Contains) > 0 ||
		len(r.Excludes) > 0 ||
		strings.TrimSpace(r.StartsWith) != "" ||
		strings.TrimSpace(r.EndsWith) != "" ||
		len(r.Positions) > 0 ||
		r.MinLength > 0 ||
		r.MaxLength > 0 ||
		r.SingleWordOnly ||
		r.RealWordsOnly ||
		r.DNAMatch ||
		r.LettersOnly ||
		r.PronounceableOnly ||
		strings.TrimSpace(r.Wildcard) != ""
}

// Matches tests whether a candidate stem satisfies every active constraint in Rules.
// isSingleWord should be true when the candidate is known to be a single uncompounded word.
func Matches(stem string, r Rules, isSingleWord bool) bool {
	s := strings.ToLower(strings.TrimSpace(stem))
	if !IsValidLabel(s) {
		return false
	}
	if r.MinLength > 0 && len(s) < r.MinLength {
		return false
	}
	if r.MaxLength > 0 && len(s) > r.MaxLength {
		return false
	}
	if r.SingleWordOnly {
		if !isSingleWord || strings.Contains(s, "-") || !lettersOnlyRe.MatchString(s) {
			return false
		}
	}
	if r.LettersOnly && !lettersOnlyRe.MatchString(s) {
		return false
	}
	if r.PronounceableOnly && !IsPronounceable(s) {
		return false
	}
	if sw := strings.ToLower(strings.TrimSpace(r.StartsWith)); sw != "" {
		if !strings.HasPrefix(s, sw) {
			return false
		}
	}
	if ew := strings.ToLower(strings.TrimSpace(r.EndsWith)); ew != "" {
		if !strings.HasSuffix(s, ew) {
			return false
		}
	}
	for _, needle := range r.Contains {
		n := strings.ToLower(strings.TrimSpace(needle))
		if n != "" && !strings.Contains(s, n) {
			return false
		}
	}
	for _, banned := range r.Excludes {
		b := strings.ToLower(strings.TrimSpace(banned))
		if b != "" && strings.Contains(s, b) {
			return false
		}
	}
	for _, pos := range r.Positions {
		val := strings.ToLower(strings.TrimSpace(pos.Value))
		if val == "" || pos.Index == 0 {
			continue
		}
		var start int
		if pos.Index > 0 {
			start = pos.Index - 1
		} else {
			start = len(s) + pos.Index - (len(val) - 1)
		}
		if start < 0 || start+len(val) > len(s) {
			return false
		}
		if s[start:start+len(val)] != val {
			return false
		}
	}
	if wc := strings.TrimSpace(r.Wildcard); wc != "" {
		if !matchWildcard(s, wc) {
			return false
		}
	}
	return true
}

// matchWildcard matches '?' (any single char), '*' (any 0+ chars),
// uppercase 'C' (consonant), uppercase 'V' (vowel), and literal characters.
func matchWildcard(s, pattern string) bool {
	si, pi := 0, 0
	starIdx, matchIdx := -1, 0
	for si < len(s) {
		if pi < len(pattern) && matchPatternChar(s[si], pattern[pi]) {
			si++
			pi++
		} else if pi < len(pattern) && pattern[pi] == '*' {
			starIdx = pi
			matchIdx = si
			pi++
		} else if starIdx != -1 {
			pi = starIdx + 1
			matchIdx++
			si = matchIdx
		} else {
			return false
		}
	}
	for pi < len(pattern) && pattern[pi] == '*' {
		pi++
	}
	return pi == len(pattern)
}

func matchPatternChar(ch, pat byte) bool {
	switch pat {
	case '?':
		return true
	case 'V':
		return ch >= 'a' && ch <= 'z' && IsVowel(ch)
	case 'C':
		return ch >= 'a' && ch <= 'z' && !IsVowel(ch)
	default:
		if pat >= 'A' && pat <= 'Z' {
			pat = pat - 'A' + 'a'
		}
		return ch == pat
	}
}
