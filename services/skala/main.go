// Service skala : le calculateur SKALA, qui imprime l'ORM par cycles et avec retard.
//
//	écoute  sim.clock, plant.cps-suz.state
//	émet    evt.skala.orm_printout
package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"

	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
)

func main() {
	url := getenv("NATS_URL", nats.DefaultURL)
	// Le flux est en mémoire : NATS redémarré, il faut le redéclarer.
	nc, err := nats.Connect(url, nats.Name("skala"), nats.MaxReconnects(-1), nats.ReconnectHandler(ensureStream))
	if err != nil {
		log.Fatalf("connexion NATS : %v", err)
	}
	defer nc.Drain()
	log.Printf("connecté à %s", url)
	ensureStream(nc)

	var mu sync.Mutex
	var skala Skala

	must(nc.Subscribe("plant.cps-suz.state", func(m *nats.Msg) {
		var r struct {
			Epoch int     `json:"epoch"`
			ORM   float64 `json:"orm"`
		}
		if json.Unmarshal(m.Data, &r) != nil {
			return
		}
		mu.Lock()
		skala.OnRods(r.Epoch, r.ORM)
		mu.Unlock()
	}))

	must(nc.Subscribe("sim.clock", func(m *nats.Msg) {
		var c struct {
			Epoch int     `json:"epoch"`
			T     float64 `json:"t"`
		}
		if json.Unmarshal(m.Data, &c) != nil {
			return
		}
		mu.Lock()
		out := skala.OnClock(c.Epoch, c.T)
		mu.Unlock()
		for _, p := range out {
			log.Print(p.Text)
			data, _ := json.Marshal(p)
			nc.Publish("evt.skala.orm_printout", data)
		}
	}))

	go func() {
		http.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
		http.HandleFunc("/readyz", func(w http.ResponseWriter, _ *http.Request) {
			if !nc.IsConnected() {
				w.WriteHeader(http.StatusServiceUnavailable)
			}
		})
		log.Fatal(http.ListenAndServe(":"+getenv("HEALTH_PORT", "8084"), nil))
	}()

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig
}

// ensureStream déclare le flux des événements (même configuration dans chaque service, idempotent).
func ensureStream(nc *nats.Conn) {
	js, err := jetstream.New(nc)
	if err == nil {
		_, err = js.CreateOrUpdateStream(context.Background(), jetstream.StreamConfig{
			Name: "PLANT_EVENTS", Subjects: []string{"evt.>"}, Storage: jetstream.MemoryStorage, MaxMsgsPerSubject: 200,
		})
	}
	if err != nil {
		log.Printf("flux PLANT_EVENTS indisponible : %v", err)
	}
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
