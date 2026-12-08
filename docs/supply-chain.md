# Chaîne logicielle — compte rendu

Branche `tp/02-supply-chain`. Images publiées sur GHCR : `ghcr.io/godwindows/tchernobyl-{reactor-core,alarms,cps-suz,skala,frontend}`.
Les manifestes Kubernetes utilisent toujours les images Docker Hub, hors de ce TP.

## 0. Inventaire des références

Avant le TP, le dépôt n'avait aucun workflow, donc aucune ligne `uses:`. Les 8 lignes `FROM` étaient toutes **mutables** (tag seul) :

| Fichier | Avant | Après |
|---|---|---|
| `frontend/Dockerfile` | `node:24-alpine` | `node:24-alpine@sha256:c20202e3…` |
| `frontend/Dockerfile` | `nginxinc/nginx-unprivileged:1.29-alpine` | `…@sha256:0c79d56a…` |
| `services/reactor-core/Dockerfile`, `services/alarms/Dockerfile` | `python:3.13-slim` | `python:3.13-slim@sha256:168d3a5d…` |
| `services/cps-suz/Dockerfile`, `services/skala/Dockerfile` | `golang:1.26-alpine` | `golang:1.26-alpine@sha256:ecb67f98…` |
| idem | `gcr.io/distroless/static:nonroot` | `…@sha256:8ce6dd87…` |

Les 15 lignes `uses:` ajoutées dans `.github/workflows/` désignent un commit complet, avec la version lisible en commentaire.
Pour `anchore/sbom-action`, `aquasecurity/trivy-action` et `github/codeql-action`, les tags sont annotés : le SHA retenu est
celui du commit (`refs/tags/vX^{}`), pas celui de l'objet tag.

Le tag est conservé à côté du digest : il dit ce que l'on voulait, le digest dit ce que l'on a eu. Docker ignore le tag
quand un digest est présent.

Il reste une référence mutable hors du périmètre `FROM`/`uses:` : `nats:2.12-alpine` dans `docker-compose.yml` et `deploy/k8s/nats.yaml`.

## 1. Modèle de risques

| Élément | Substitution | Impact | Contrôle qui réduit le risque |
|---|---|---|---|
| Action GitHub | Le tag majeur `v7` est déplacé vers un commit malveillant (compte du mainteneur compromis, comme pour `tj-actions/changed-files` en 2025). | Code arbitraire dans le job, avec ses permissions : `GITHUB_TOKEN` en écriture sur les paquets, jeton OIDC. On peut alors publier et **signer** une image piégée sous l'identité du dépôt. | SHA complet + politique locale (`scripts/supply_chain_policy.py`, exécutée en CI). Dependabot fait passer chaque mise à jour par une PR relue. Permissions minimales par job : `permissions: {}` au niveau du workflow. |
| Image de base | Le manifeste derrière `python:3.13-slim` est remplacé, sur le registre ou par un miroir intermédiaire. | Une couche système modifiée se retrouve dans toutes les images construites ensuite, sans changement visible dans le dépôt. | Digest dans `FROM` : un manifeste différent a un autre digest, donc le build échoue au lieu d'embarquer autre chose. Dependabot propose les nouveaux digests. |
| Image produite | `latest` (ou tout tag) est déplacé après le scan, vers une image non scannée ou étrangère. | On déploie autre chose que ce qui a été testé, scanné et signé. Le scan a eu lieu, mais sur un autre objet. | Le digest sort de Buildx et sert à **toutes** les étapes : SBOM, signature, attestations, vérification, Trivy. Aucun tag n'est relu. La signature et les attestations portent sur le digest : un tag déplacé désigne un objet non signé, que `cosign verify` refuse. |

## 4. Dependency review et Trivy

- **Dependency review** compare les manifestes et lockfiles de la branche de la PR avec ceux de la base (`package-lock.json`,
  `go.sum`, `requirements.txt`, actions…). Il répond à la question « cette PR **ajoute-t-elle** une dépendance vulnérable
  (seuil `high`) ? ». Il intervient avant la fusion, sur le **changement**, et connaît l'intention du développeur.
- **Trivy** analyse l'image finale publiée : paquets Debian ou Alpine de la base, bibliothèques réellement installées, binaires Go.
  Il voit ce qui n'apparaît dans aucun manifeste (couches de l'image de base, dépendances transitives résolues au build) et les
  vulnérabilités publiées **après** la fusion. En revanche, il ne sait pas quelle PR a introduit le problème.

Les deux sont complémentaires : l'un garde la porte d'entrée du code, l'autre inspecte l'artefact livré.

Prérequis côté dépôt (Settings → Security) : graphe de dépendances et alertes Dependabot activés. Sans graphe de dépendances,
l'action échoue.

## 5. SBOM

Après le push, `anchore/sbom-action` (Syft) analyse `image@digest`, avec le digest pris dans `steps.build.outputs.digest`.
Il produit un SPDX JSON par image (`<image>.spdx.json`), publié dans l'artefact `sbom-<image>` (7 jours) avec
`image.txt` (la référence exacte).

Retrouver un paquet système et une bibliothèque applicative :

```bash
gh run download <run-id> -n sbom-alarms
jq -r '.packages[] | select(.externalRefs[]?.referenceLocator | startswith("pkg:deb"))  | "\(.name) \(.versionInfo)"' alarms.spdx.json | head -3
jq -r '.packages[] | select(.externalRefs[]?.referenceLocator | startswith("pkg:pypi")) | "\(.name) \(.versionInfo)"' alarms.spdx.json
```

Essai local sur l'image `alarms` : SPDX-2.3, 97 paquets, dont `apt 3.0.4` (deb, système) et `nats-py 2.17.0` (pypi, applicatif).

## 6–7. Signature, attestations, vérification

Le job `supply-chain` ne tourne qu'après `publish`, sur `main`. Ses permissions :
`contents: read`, `packages: write` (signatures et attestations poussées sur GHCR), `id-token: write` (OIDC),
`attestations: write`, `security-events: write` (SARIF). Il n'utilise ni clé privée, ni secret de signature :
Cosign obtient un certificat Fulcio éphémère lié à l'identité OIDC du workflow.

Ordre des étapes : signer → attester la provenance → attester le SBOM → `cosign verify` → `gh attestation verify`
(provenance SLSA, puis SBOM SPDX, chacun limité à son `--predicate-type`) → Trivy sur **le même** `image@digest` → SARIF dans Code scanning.

Identité attendue du certificat :
`https://github.com/GodWindows/tchernobyl/.github/workflows/ci.yml@refs/heads/main`.

## 8. Lecture des preuves (à compléter après la première exécution sur `main`)

| Preuve | Valeur | Où la trouver |
|---|---|---|
| Digest vérifié | `ghcr.io/godwindows/tchernobyl-alarms@sha256:…` | résumé du run (`publish`) ou `image.txt` |
| Identité du certificat Cosign | `https://github.com/GodWindows/tchernobyl/.github/workflows/ci.yml@refs/heads/main` | sortie de `cosign verify` |
| Dépôt et commit dans la provenance | … | commande ci-dessous |
| Deux composants du SBOM | … | commandes de la section 5 |
| Rapport Trivy | `https://github.com/GodWindows/tchernobyl/security/code-scanning?query=tool%3ATrivy` | Security → Code scanning |

```bash
REF=ghcr.io/godwindows/tchernobyl-alarms@sha256:...
cosign verify --certificate-identity https://github.com/GodWindows/tchernobyl/.github/workflows/ci.yml@refs/heads/main \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com "$REF" | jq -r '.[0].optional.Subject'
gh attestation verify "oci://$REF" --repo GodWindows/tchernobyl --predicate-type https://slsa.dev/provenance/v1 --format json \
  | jq -r '.[0].verificationResult.statement.predicate.buildDefinition.resolvedDependencies[0] | "\(.uri) \(.digest.gitCommit)"'
```
