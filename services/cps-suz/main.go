// Service cps-suz : les 211 barres de contrôle et le régulateur automatique.
//
//	écoute  sim.clock (pas de temps), plant.reactor-core.state (puissance pour le régulateur)
//	publie  plant.cps-suz.state
//	répond  plant.cps-suz.cmd, plant.cps-suz.layout
package main

import (
	"encoding/json"
	"log"
	"math"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"

	"github.com/nats-io/nats.go"
)

type clockMsg struct {
	Epoch int     `json:"epoch"`
	T     float64 `json:"t"`
	Dt    float64 `json:"dt"`
}

type reply struct {
	OK    bool   `json:"ok"`
	Error string `json:"error,omitempty"`
}

func round3(v float64) float64 { return math.Round(v*1000) / 1000 }

func main() {
	url := getenv("NATS_URL", nats.DefaultURL)
	nc, err := nats.Connect(url, nats.Name("cps-suz"), nats.MaxReconnects(-1))
	if err != nil {
		log.Fatalf("connexion NATS : %v", err)
	}
	defer nc.Drain()
	log.Printf("connecté à %s", url)

	var mu sync.Mutex
	bank, epoch := NewBank(), 0
	groups := make([]string, NRods)
	for i, r := range bank.Rods {
		groups[i] = r.Group
	}

	publish := func(t float64) {
		z := make([]float64, NRods)
		for i, v := range bank.Z {
			z[i] = round3(v)
		}
		data, _ := json.Marshal(map[string]any{
			"epoch": epoch, "t": t, "z": z, "groups": groups,
			"orm":       round3(bank.ORM()),
			"regulator": map[string]any{"mode": bank.Regulator, "setpoint_mw": bank.SetpointMW},
			"az5":       bank.AZ5,
			"moving":    bank.Moving(),
		})
		nc.Publish("plant.cps-suz.state", data)
	}

	must(nc.Subscribe("sim.clock", func(m *nats.Msg) {
		var c clockMsg
		if json.Unmarshal(m.Data, &c) != nil {
			return
		}
		mu.Lock()
		defer mu.Unlock()
		if c.Epoch != epoch { // nouvelle simulation : retour à l'état de 01:08
			bank, epoch = NewBank(), c.Epoch
			log.Printf("réinitialisation (epoch %d)", epoch)
		}
		bank.Step(c.Dt)
		publish(c.T)
	}))

	must(nc.Subscribe("plant.reactor-core.state", func(m *nats.Msg) {
		var s struct {
			Epoch   int     `json:"epoch"`
			PowerMW float64 `json:"power_mw"`
		}
		if json.Unmarshal(m.Data, &s) != nil {
			return
		}
		mu.Lock()
		if s.Epoch == epoch {
			bank.PowerMW = s.PowerMW
		}
		mu.Unlock()
	}))

	must(nc.Subscribe("plant.cps-suz.cmd", func(m *nats.Msg) {
		var c Command
		r := reply{OK: true}
		if err := json.Unmarshal(m.Data, &c); err != nil {
			r = reply{Error: "JSON invalide"}
		} else {
			mu.Lock()
			err = bank.Apply(c)
			mu.Unlock()
			if err != nil {
				r = reply{Error: err.Error()}
			}
		}
		log.Printf("cmd %s -> ok=%v %s", m.Data, r.OK, r.Error)
		data, _ := json.Marshal(r)
		m.Respond(data)
	}))

	layout, _ := json.Marshal(Layout())
	must(nc.Subscribe("plant.cps-suz.layout", func(m *nats.Msg) { m.Respond(layout) }))

	go func() {
		http.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
		http.HandleFunc("/readyz", func(w http.ResponseWriter, _ *http.Request) {
			if !nc.IsConnected() {
				w.WriteHeader(http.StatusServiceUnavailable)
			}
		})
		log.Fatal(http.ListenAndServe(":"+getenv("HEALTH_PORT", "8082"), nil))
	}()

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig
}

func getenv(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func must(_ *nats.Subscription, err error) {
	if err != nil {
		log.Fatal(err)
	}
}
