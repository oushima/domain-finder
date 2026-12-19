package scanner

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCheckRDAPAvailableAndTaken(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/taken.test":
			w.Header().Set("Content-Type", "application/rdap+json")
			_, _ = w.Write([]byte(`{
				"events":[{"eventAction":"registration","eventDate":"2020-01-01T00:00:00Z"},{"eventAction":"expiration","eventDate":"2030-01-01T00:00:00Z"}],
				"nameservers":[{"ldhName":"ns1.example.test"}],
				"entities":[{"roles":["registrar"],"vcardArray":["vcard",[["fn",{},"text","Cloudflare, Inc."]]]}]
			}`))
		case "/free.test":
			w.WriteHeader(http.StatusNotFound)
		default:
			w.WriteHeader(http.StatusInternalServerError)
		}
	}))
	defer srv.Close()

	s := New()
	rdapServers["test"] = srv.URL + "/"
	defer delete(rdapServers, "test")

	taken := s.Check(context.Background(), "taken", "test")
	if taken.Status != StatusTaken {
		t.Fatalf("expected taken, got %s", taken.Status)
	}
	if taken.Registrar != "Cloudflare, Inc." {
		t.Fatalf("expected registrar Cloudflare, Inc., got %q", taken.Registrar)
	}

	free := s.Check(context.Background(), "free", "test")
	if free.Status != StatusAvailable {
		t.Fatalf("expected available, got %s", free.Status)
	}
}
