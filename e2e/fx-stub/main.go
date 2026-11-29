// Command fx-stub serves the fixed exchange rates the end-to-end harness uses,
// offline, in both provider shapes the API reads: Frankfurter's
// /v1/latest?base=XXX and the fawazahmed0 currency-api's
// /v1/currencies/{base}.min.json.
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"math/big"
	"net/http"
	"os"
	"strings"
	"time"
)

const rateDate = "2026-01-15"

type currency struct {
	code   string
	perUSD *big.Rat
}

// Every pair of perUSD values divides into a terminating decimal, so a
// converted total is exact and predictable.
var currencies = []currency{
	{code: "USD", perUSD: big.NewRat(1, 1)},
	{code: "EUR", perUSD: big.NewRat(4, 5)},
	{code: "CAD", perUSD: big.NewRat(5, 4)},
	{code: "THB", perUSD: big.NewRat(40, 1)},
	{code: "TWD", perUSD: big.NewRat(32, 1)},
	{code: "JPY", perUSD: big.NewRat(160, 1)},
}

// Frankfurter does not publish TWD; the fallback provider does.
var frankfurterExcluded = map[string]bool{"TWD": true}

type frankfurterBody struct {
	Amount json.Number            `json:"amount"`
	Base   string                 `json:"base"`
	Date   string                 `json:"date"`
	Rates  map[string]json.Number `json:"rates"`
}

func main() {
	addr := flag.String("addr", envOr("FX_STUB_ADDR", "127.0.0.1:18090"), "listen address")
	flag.Parse()

	mux := http.NewServeMux()
	mux.HandleFunc("/v1/latest", handleFrankfurter)
	mux.HandleFunc("/v1/currencies/", handleCurrencyAPI)

	server := &http.Server{
		Addr:              *addr,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}
	log.Printf("fx-stub listening on %s with rates dated %s", *addr, rateDate)
	if err := server.ListenAndServe(); err != nil {
		log.Fatalf("serve fixed rates: %v", err)
	}
}

func handleFrankfurter(w http.ResponseWriter, r *http.Request) {
	base, ok := lookup(strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("base"))))
	if !ok || frankfurterExcluded[base.code] {
		writeNotFound(w)
		return
	}

	rates := make(map[string]json.Number, len(currencies))
	for _, target := range currencies {
		if target.code == base.code || frankfurterExcluded[target.code] {
			continue
		}
		rate, err := quote(base, target)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		rates[target.code] = json.Number(rate)
	}

	body, err := json.Marshal(frankfurterBody{
		Amount: json.Number("1.0"),
		Base:   base.code,
		Date:   rateDate,
		Rates:  rates,
	})
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, body)
}

func handleCurrencyAPI(w http.ResponseWriter, r *http.Request) {
	raw := strings.TrimPrefix(r.URL.Path, "/v1/currencies/")
	if !strings.HasSuffix(raw, ".min.json") {
		writeNotFound(w)
		return
	}
	base, ok := lookup(strings.ToUpper(strings.TrimSuffix(raw, ".min.json")))
	if !ok {
		writeNotFound(w)
		return
	}

	rates := make(map[string]json.Number, len(currencies))
	for _, target := range currencies {
		if target.code == base.code {
			continue
		}
		rate, err := quote(base, target)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		rates[strings.ToLower(target.code)] = json.Number(rate)
	}

	dateJSON, err := json.Marshal(rateDate)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	ratesJSON, err := json.Marshal(rates)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	body, err := json.Marshal(map[string]json.RawMessage{
		"date":                     dateJSON,
		strings.ToLower(base.code): ratesJSON,
	})
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, body)
}

func lookup(code string) (currency, bool) {
	for _, candidate := range currencies {
		if candidate.code == code {
			return candidate, true
		}
	}
	return currency{}, false
}

func quote(base, target currency) (string, error) {
	return decimalString(new(big.Rat).Quo(target.perUSD, base.perUSD))
}

func decimalString(value *big.Rat) (string, error) {
	for scale := 0; scale <= 18; scale++ {
		text := value.FloatString(scale)
		parsed, ok := new(big.Rat).SetString(text)
		if ok && parsed.Cmp(value) == 0 {
			if strings.Contains(text, ".") {
				text = strings.TrimRight(strings.TrimRight(text, "0"), ".")
			}
			return text, nil
		}
	}
	return "", fmt.Errorf("%s has no terminating decimal", value.RatString())
}

func writeJSON(w http.ResponseWriter, status int, body []byte) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write(append(body, '\n'))
}

func writeNotFound(w http.ResponseWriter) {
	writeJSON(w, http.StatusNotFound, []byte("{\"message\":\"not found\"}"))
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
