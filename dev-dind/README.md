# Homelab dev — panel z prawdziwym Dockerem, edycja z Windows (HMR + reload)

Powtarzalny dev stack Homelab Dashboard w WSL `HomelabTest-3b847fce6b`, dostępny
wyłącznie przez **http://localhost:8051** (loopback Windows). Jedno źródło kodu:
`C:\Users\macck\server-manager` — edycja na Windows od razu daje HMR (Vite,
polling) i reload (Uvicorn, watchfiles). Panel zarządza **wyłącznie prywatnym,
testowym daemonem Docker**; wspólny dockerd (8021/8022/8041, audp2\*) pozostaje
niewidoczny w dev panelu i nietknięty.

## Architektura

```
Windows localhost:8051 → WSL 127.0.0.1:8051
  → kontener DinD (docker:28-dind, privileged, vfs, sieć 10.213.77.0/24)
      unix:///run/dind/dind.sock → prywatny dockerd (BEZ TCP)
        ├─ backend: homelab-backend:devdind-8051 (budowany przez dev.sh z checkoutu)
        │    /app/app ← backend/app (bind), /app/data ← wolumen dev_data,
        │    /var/run/docker.sock:ro ← TYLKO sock prywatnego daemona
        └─ frontend: node:20-slim, vite (proxy /api i /ws → backend), publish 5173
```

## Wymagania

- Wspólny dockerd WSL (`unix:///var/run/docker.sock`) musi działać. Po zimnym
  starcie WSL uruchom go **w osobnym oknie PowerShell** (tylko gdy nie działa;
  bez żadnych zmian konfiguracji; okno musi pozostać otwarte albo użyj swojej
  istniejącej metody):
  `wsl.exe -d HomelabTest-3b847fce6b -- dockerd --host=unix:///var/run/docker.sock`
  `dev.sh` nie startuje, nie restartuje i nie konfiguruje daemona — bez niego
  kończy się czytelnym błędem (fail-fast).
- Pierwszy `up` potrzebuje sieci (pull docker:28-dind i node:20-slim, build
  obrazu backendu; kolejne starty są szybkie dzięki cache).

## Użycie (Windows PowerShell)

```powershell
wsl.exe -d HomelabTest-3b847fce6b sh /mnt/c/Users/macck/server-manager/dev-dind/dev.sh up
# też: rebuild | stop | down | status | logs [dind|backend|frontend]
```

- `up` — start DinD, build obrazu z checkoutu (gdy pliki się zmienią, compose
  sam odtworzy backend), start stacku, ewentualna inicjalizacja konta.
- `rebuild` — jawny rebuild obrazu i **restart wyłącznie backendu** (np. po
  zmianie `requirements.txt`); nie dotyka frontendu.
- Zmiana `package.json`/`package-lock.json` (frontend): `dev.sh stop`, potem
  `dev.sh up` — przy starcie kontener porówna lockfile z kopią w `node_modules`
  i sam wykona `npm ci`.
- `stop`/`down` — bez kasowania danych (wolumeny zostają; brak tu polecenia
  czyszczenia).
- Logowanie: `devadmin`; hasło w `/root/dev-env-8051/credentials.txt` (0600):
  `wsl.exe -d HomelabTest-3b847fce6b cat /root/dev-env-8051/credentials.txt`.

## Bezpieczeństwo

- **Privileged DinD nie jest granicą bezpieczeństwa** wobec wrogich obrazów
  (pełny dostęp do kernela WSL). Tylko dev/test; nie wystawiaj 8051 poza host.
- Jedyna ekspozycja: `127.0.0.1:8051`. Sieć DinD (10.213.77.0/24) jest poza
  NAT WSL i poza bridge'ami dockerd — adres IP kontenera DinD nie jest osiągalny
  z Windows (zweryfikowane). Backend nie publikuje żadnego portu.
- Środowisko dev (własny JWT) żyje w `/root/dev-env-8051/backend.env` (0600);
  repo `backend/.env` jest ignorowane przez stack i nigdy przez nie nie
  modyfikowane, a `.dockerignore` wyklucza je z build contextu. Sekrety nie są
  drukowane; `backend/.env` jest w `.gitignore`.
- Wszystkie wywołania Dockera w `dev.sh` podają jawnie sock (flaga `--host`) —
  żaden `DOCKER_CONTEXT`/`DOCKER_HOST` użytkownika nie przekieruje komend.

## Ograniczenia

- Wewnętrzny dockerd działa na `vfs` (overlay2 w DinD niemożliwy) — wolniejsze
  buildy/pull.
- Zmiany `backend/app/**` i `frontend/src/**` wchodzą live; zmiana
  `requirements.txt` → `dev.sh rebuild` (komendy dla frontendu patrz wyżej).
- W dev panelu przetestowano: health, auth, listę kontenerów, lifecycle
  (start/stop/remove), WS przez proxy Vite, logi. **Marketplace i Compose apply
  nie były testowane w tym środowisku** — ich działanie tu nie jest deklarowane.
- Git uruchomiony z WSL na `/mnt/c` pokazuje wszystkie pliki jako zmienione
  (drvfs 0777) — używaj gita z Windows albo `git -c core.fileMode=false`.

## Pliki

- `docker-compose.dind.yml` — DinD na wspólnym daemonie (jedyny port 8051,
  wolumen na stan prywatnego daemona, mirror repo 1:1).
- `docker-compose.stack.yml` — stack na prywatnym daemonie.
- `dev.sh` — jedyne sterowanie.
- `frontend/vite.config.ts` — wspólny config Vite; dev-dind przełącza go
  envami `HOMELAB_PROXY_TARGET`/`HOMELAB_WS_TARGET`/`HOMELAB_USE_POLLING`
  (bez nich — zachowanie lokalnego dev bez zmian).
- `../backend/.dockerignore` — sekrety i cache poza build context.
