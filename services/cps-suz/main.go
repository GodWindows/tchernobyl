// Service cps-suz : les 211 barres de contrôle et le régulateur automatique.
//
//	écoute  sim.clock (pas de temps), plant.reactor-core.state (puissance pour le régulateur),
//	        plant.cps-suz.cmd (commandes, sans réponse)
//	publie  plant.cps-suz.state
//	émet    evt.cps-suz.layout (au démarrage), un événement par commande acceptée,
//	        evt.cps-suz.command_rejected sinon
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"

	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
)

type clockMsg struct {
	Epoch int     `json:"epoch"`
	T     float64 `json:"t"`
	Dt    float64 `json:"dt"`
}

func round3(v float64) float64 { return math.Round(v*1000) / 1000 }

func main() {
	url := getenv("NATS_URL", nats.DefaultURL)
	// Disposition fixe des barres : un événement conservé par JetStream, rejoué par l'interface.
	// Le flux est en mémoire : à chaque (re)connexion on le redéclare et on republie la disposition.
	layout, _ := json.Marshal(map[string]any{"rods": Layout()})
	announce := func(nc *nats.Conn) {
		ensureStream(nc)
		nc.Publish("evt.cps-suz.layout", layout)
	}
	nc, err := nats.Connect(url, nats.Name("cps-suz"), nats.MaxReconnects(-1), nats.ReconnectHandler(announce))
	if err != nil {
		log.Fatalf("connexion NATS : %v", err)
	}
	defer nc.Drain()
	log.Printf("connecté à %s", url)
	announce(nc)

	var mu sync.Mutex
	bank, epoch, lastT := NewBank(), 0, 0.0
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
		lastT = c.T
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

	emit := func(subject, level, text string) {
		data, _ := json.Marshal(map[string]any{"epoch": epoch, "t": lastT, "level": level, "text": text})
		nc.Publish(subject, data)
	}

	must(nc.Subscribe("plant.cps-suz.cmd", func(m *nats.Msg) {
		var c Command
		err := json.Unmarshal(m.Data, &c)
		mu.Lock()
		defer mu.Unlock()
		if err == nil {
			err = bank.Apply(c)
		}
		log.Printf("cmd %s -> %v", m.Data, err)
		if err != nil {
			emit("evt.cps-suz.command_rejected", "danger", fmt.Sprintf("Commande refusée (%s) : %v", c.Op, err))
			return
		}
		subject, level, text := Describe(c)
		emit(subject, level, text)
	}))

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
