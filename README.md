# Tchernobyl, tranche 4 — 26 avril 1986, 01:08

Simulation pédagogique de la salle de commande, quinze minutes avant l'explosion.
Le joueur peut **rejouer la séquence historique** (essai à 01:23:04, AZ-5 à 01:23:40, destruction
quelques secondes plus tard) ou **éviter l'accident** (renfoncer les barres par petits paquets,
remonter l'ORM au-dessus de 15, puis arrêter le réacteur).

C'est une simulation : modèle à un seul nœud, ordres de grandeur plausibles, pas un code de sûreté.

## Architecture

```
navigateur ──ws /nats──► frontend (nginx) ──► NATS + JetStream ◄──► reactor-core (Python/numpy)
                                                            ◄──► cps-suz      (Go)
                                                            ◄──► alarms       (Python)
                                                            ◄──► skala        (Go)
```

Le système est **piloté par les événements** : aucun service n'en appelle un autre ni n'attend de réponse.
Chacun réagit à ce que les autres publient et publie à son tour :

- **états** (`plant.<service>.state`, `sim.clock`) : la télémétrie, 10 Hz, NATS simple, sans historique ;
- **commandes** (`*.cmd`) : des intentions envoyées sans réponse attendue (fire-and-forget) ;
- **événements** (`evt.<service>.<fait>`) : ce qui s'est passé (commande acceptée ou refusée, alarme, impression SKALA…),
  conservés par JetStream dans le flux `PLANT_EVENTS`.

L'interface rejoue ce flux depuis le début puis le suit : le journal de quart est donc le même sur tous les postes
et survit à un rechargement de la page.

| Composant | Rôle |
|---|---|
| `frontend/` | React + TS + Vite, Zustand, uPlot, carte SVG des 211 barres. nginx sert le build et relaie `/nats` vers le WebSocket NATS (même origine, aucune config côté navigateur). |
| `services/reactor-core/` | Cinétique ponctuelle à 6 groupes, vide, Doppler, graphite, xénon/iode, effet de pointe des barres. Porte aussi **provisoirement** l'horloge, les 8 pompes et la turbine TG-8. |
| `services/cps-suz/` | Les 211 barres (139 RR, 12 AR, 12 LAR, 24 USP, 24 AZ), servomoteurs à 0,4 m/s, régulateur automatique AR/LAR, AZ-5, calcul de l'ORM. |
| `services/alarms/` | Les annonciateurs de la salle de commande : réévalue les règles d'exploitation de 1986 à chaque top d'horloge, publie les alarmes actives et un événement à chaque alarme qui apparaît ou disparaît. |
| `services/skala/` | Le calculateur SKALA : l'ORM n'était pas affichée en continu. Relevé toutes les 120 s simulées, imprimé 60 s plus tard : les opérateurs pilotaient sur une valeur périmée. |
| NATS | Bus pub/sub, JetStream (flux `PLANT_EVENTS` en mémoire, 200 messages par sujet, déclaré par chaque service au démarrage et à la reconnexion). |

### Sujets NATS

| Sujet | Émetteur | Contenu |
|---|---|---|
| `sim.clock` | reactor-core | `epoch`, `t`, `dt`, `time`, `speed`, `paused`, `running` — 10 Hz |
| `plant.reactor-core.state` | reactor-core | puissance, période, réactivités ($), vide, températures, xénon, pression, `destroyed` |
| `plant.mcp-loops.state` | reactor-core | 8 pompes (marche, vitesse, débit, alimentation) |
| `plant.turbine.state` | reactor-core | vannes d'arrêt, vitesse |
| `plant.cps-suz.state` | cps-suz | `z[211]` (m, 0 = retirée), `groups[211]`, `orm`, régulateur, `az5` |
| `plant.alarms.state` | alarms | `active: [{id, level, text}]` — 10 Hz |

Commandes (publiées sans réponse ; le résultat arrive comme événement) :

| Sujet | Exemples |
|---|---|
| `sim.clock.cmd` | `{"op":"pause"}`, `{"op":"resume"}`, `{"op":"speed","value":10}`, `{"op":"reset"}` |
| `plant.cps-suz.cmd` | `{"op":"move_group","group":"RR","target":7,"count":10}`, `{"op":"move_rod","id":42,"target":3.5}`, `{"op":"stop"}`, `{"op":"regulator","mode":"AR","setpoint_mw":200}`, `{"op":"az5"}` |
| `plant.mcp-loops.cmd` | `{"op":"stop_pump","pump":3}`, `{"op":"start_pump","pump":3}` |
| `plant.turbine.cmd` | `{"op":"close_stop_valves"}` (lance l'essai) |

### Événements (flux JetStream `PLANT_EVENTS`)

Enveloppe commune : `{"epoch", "t", "level": "info"|"ok"|"warn"|"danger", "text"}` ; `text` est la ligne du journal.

| Sujet | Émetteur | Quand |
|---|---|---|
| `evt.sim.reset`, `evt.sim.paused`, `evt.sim.resumed`, `evt.sim.speed_changed` | reactor-core | commande d'horloge acceptée |
| `evt.mcp-loops.pump_started`, `evt.mcp-loops.pump_stopped` | reactor-core | pompe démarrée ou arrêtée |
| `evt.turbine.stop_valves_closed` | reactor-core | essai lancé |
| `evt.reactor-core.destroyed` | reactor-core | destruction du cœur |
| `evt.cps-suz.group_moved`, `rod_moved`, `rods_stopped`, `regulator_changed`, `az5_engaged` | cps-suz | commande de barres acceptée |
| `evt.cps-suz.layout` | cps-suz | à la connexion : `{"rods": [{id, group, x, y}]}` (disposition fixe) |
| `evt.<service>.command_rejected` | service visé | commande refusée, raison dans `text` |
| `evt.alarms.raised`, `evt.alarms.cleared` | alarms | alarme apparue ou disparue (`alarm` : identifiant stable) |
| `evt.skala.orm_printout` | skala | impression de l'ORM (`orm`, `measured_t`) |

```bash
nats sub --stream PLANT_EVENTS --all 'evt.>'   # relire tout le journal (nats-box)
```

Les types TypeScript de `frontend/src/types.ts` font office de contrat.
`epoch` change à chaque relance : cps-suz se réinitialise, reactor-core ignore les positions d'une simulation précédente.

## Lancer

```bash
docker compose up --build          # http://localhost:8088
```

Développement de l'interface (NATS exposé sur l'hôte, ports changeables si déjà pris) :

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
cd frontend && npm install && npm run dev   # http://localhost:5173, /nats relayé vers localhost:8080
```

## Kubernetes (Minikube)

Prérequis : [Docker](https://www.docker.com/get-started/), [Minikube](https://minikube.sigs.k8s.io/docs/start/), `kubectl`.

Les images sont publiées sur Docker Hub (amd64 et arm64) :
[`godwindows/tchernobyl-reactor-core`](https://hub.docker.com/r/godwindows/tchernobyl-reactor-core),
[`godwindows/tchernobyl-cps-suz`](https://hub.docker.com/r/godwindows/tchernobyl-cps-suz),
[`godwindows/tchernobyl-alarms`](https://hub.docker.com/r/godwindows/tchernobyl-alarms),
[`godwindows/tchernobyl-skala`](https://hub.docker.com/r/godwindows/tchernobyl-skala),
[`godwindows/tchernobyl-frontend`](https://hub.docker.com/r/godwindows/tchernobyl-frontend).
Pour les reconstruire (facultatif) :

```bash
for s in reactor-core cps-suz alarms skala; do
  docker buildx build --platform linux/amd64,linux/arm64 -t godwindows/tchernobyl-$s:2 --push services/$s
done
docker buildx build --platform linux/amd64,linux/arm64 -t godwindows/tchernobyl-frontend:2 --push frontend
```

Démarrer le cluster puis déployer (namespace `tchernobyl`, adresses du bus dans la ConfigMap `tchernobyl-config`) :

```bash
minikube start --cpus=4 --memory=5000 --driver=docker
kubectl apply -k deploy/k8s
kubectl -n tchernobyl get pods
kubectl -n tchernobyl port-forward service/frontend 8088:80   # http://localhost:8088
```

Aucun Secret : le bus NATS n'a pas d'authentification et l'application ne manipule aucune donnée sensible.

## Service mesh (Istio)

[Installer Istio](https://istio.io/latest/docs/setup/getting-started/) dans le cluster, avec ses addons (Kiali, Prometheus, Grafana, Jaeger) :

```bash
istioctl install --set profile=demo -y
for a in prometheus kiali grafana jaeger; do
  kubectl apply -f https://raw.githubusercontent.com/istio/istio/release-1.32/samples/addons/$a.yaml
done
```

Le namespace `tchernobyl` porte le label `istio-injection=enabled` : redéployer suffit pour qu'un proxy Envoy
s'ajoute à chaque pod (`READY 2/2`).

```bash
kubectl apply -k deploy/k8s
kubectl -n tchernobyl rollout restart deploy   # si l'application tournait déjà sans sidecar
kubectl -n tchernobyl get pods
```

Le port client de NATS est déclaré `appProtocol: tcp`, car le serveur parle en premier et Istio ne peut pas
deviner le protocole. Les services attendent que leur sidecar soit prêt avant de démarrer
(`holdApplicationUntilProxyStarts`).

### Accès par l'Ingress gateway

Le trafic entre par l'Ingress gateway d'Istio : `deploy/k8s/gateway.yaml` (Gateway + VirtualService) route tout vers
le frontend, WebSocket `/nats` compris.

```bash
./ingress-forward.sh   # http://localhost:31380
```

Tableaux de bord du mesh :

```bash
kubectl -n istio-system port-forward deployment/kiali 20001:20001     # http://localhost:20001
kubectl -n istio-system port-forward deployment/grafana 3000:3000     # http://localhost:3000
```

`reactor-core`, `cps-suz`, `alarms` et `skala` gardent l'état en mémoire : une réplique, stratégie `Recreate`. Le frontend est sans état (2 répliques).

## Tests

```bash
cd services/reactor-core && pip install -r requirements-dev.txt && python -m pytest
cd services/cps-suz && go test ./...
cd services/alarms && pip install -r requirements-dev.txt && python -m pytest
cd services/skala && go test ./...
```

Les tests de physique fixent les trois comportements de référence :
état initial stable à 200 MW ; séquence historique → destruction 1 à 8 s après AZ-5 ;
renfoncement lent puis AZ-5 → arrêt sans dommage.

## CI et chaîne logicielle

`.github/workflows/ci.yml` : tests sur chaque PR, puis sur `main` publication sur GHCR (`ghcr.io/godwindows/tchernobyl-*`),
SBOM SPDX, signature Cosign sans clé, attestations de provenance et de SBOM, vérification de ces preuves, et Trivy
sur le même `image@digest`. Une revue des dépendances (`dependency-review.yml`, seuil `high`) s'exécute sur les PR.
Actions et images de base sont épinglées par SHA et digest, et Dependabot les tient à jour.

```bash
python3 scripts/supply_chain_policy.py   # échoue sur une action sans SHA complet ou un FROM sans digest
```

Détails, modèle de risques et lecture des preuves : [`docs/supply-chain.md`](docs/supply-chain.md).

## Le modèle en bref

- **État initial (01:08:00)** : 200 MWt, 8 pompes, ORM ≈ 14,8, xénon et graphite calculés à partir de l'historique de puissance des 26 h précédentes (palier à 50 %, chute à 30 MW à 00:28).
- **Vide** : le débit très élevé laisse l'eau à 2,5 °C de l'ébullition ; un peu plus de puissance ou un peu moins de débit fait apparaître de la vapeur, coefficient de vide +4,5 $.
- **Effet de pointe** : une barre qui part du haut chasse d'abord 1,25 m d'eau sous elle (déplaceur en graphite) avant que l'absorbant n'agisse. Le poids de cet effet augmente quand l'ORM est bas (flux tassé vers le bas). Avec l'ORM d'origine, enfoncer des dizaines de barres à la fois, comme AZ-5, rend le réacteur prompt-critique.
- **Destruction** : puissance > 32 000 MW ou combustible > 2 800 K.

Paramètres réglables en tête de `services/reactor-core/app/physics.py`.

## Pas encore modélisé

Services prévus par la cible mais absents ici : `drum-separators`, `feedwater`, `electrical`, `eccs-saor`, `protections`, `scenario`, historique en base (TimescaleDB/QuestDB).
Le flux `PLANT_EVENTS` est en mémoire : un redémarrage de NATS efface le journal (les services le redéclarent, cps-suz republie la disposition).
Pour en ajouter un, il suffit qu'il reprenne son sujet `plant.<service>.*` : reactor-core cessera alors de publier l'état correspondant.
