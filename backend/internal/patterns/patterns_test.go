package patterns

import "testing"

func TestMatchesAllCombinations(t *testing.T) {
	rules := Rules{
		Contains:   []string{"r", "la"},
		Excludes:   []string{"z"},
		StartsWith: "so",
		EndsWith:   "s",
		Positions: []PositionRule{
			{Index: 1, Value: "s"},
			{Index: 3, Value: "la"},
			{Index: -1, Value: "s"},
		},
		MinLength:         5,
		MaxLength:         8,
		SingleWordOnly:    true,
		LettersOnly:       true,
		PronounceableOnly: true,
		Wildcard:          "s?lar*",
	}

	if !Matches("solaris", rules, true) {
		t.Fatalf("expected solaris to match combined rules")
	}
	if Matches("solaris", rules, false) {
		t.Fatalf("expected non-single-word to fail SingleWordOnly")
	}
	if Matches("solarz", rules, true) {
		t.Fatalf("expected solarz to fail Excludes/EndsWith")
	}
	if Matches("polaris", rules, true) {
		t.Fatalf("expected polaris to fail StartsWith/Position 1")
	}
}

func TestWildcardPhoneticMask(t *testing.T) {
	rules := Rules{Wildcard: "CVCV"}
	if !Matches("sola", rules, true) {
		t.Fatalf("expected sola to match CVCV")
	}
	if Matches("aura", rules, true) {
		t.Fatalf("expected aura not to match CVCV")
	}
}

func TestSanitizeStem(t *testing.T) {
	cases := map[string]string{
		"  Solaris.com ": "solaris",
		"My Brand!":      "my-brand",
		"---hello---":    "hello",
	}
	for in, want := range cases {
		if got := SanitizeStem(in); got != want {
			t.Errorf("SanitizeStem(%q) = %q, want %q", in, got, want)
		}
	}
}
