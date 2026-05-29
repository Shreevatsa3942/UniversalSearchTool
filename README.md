# 🔍 Universal Search Tool

[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)
[![Zoekt](https://img.shields.io/badge/Powered%20by-Zoekt-blueviolet)](https://github.com/sourcegraph/zoekt)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

> **A blazing-fast, Zoekt-powered code search and service discovery portal for internal developer tooling.**

Search across all your GitHub repositories for code, API endpoints, and config — then instantly jump to the associated CI/CD pipeline, monitoring dashboard, logs, and platform environment.

---

## 🏗️ Architecture

```mermaid
graph LR
    subgraph Docker
        A[zoekt-mirror-github] -->|clones repos| B[Local Repo Mirror]
        B -->|indexes| C[zoekt-git-index]
        C -->|writes| D[(Zoekt Index<br/>/data/index)]
        D -->|serves| E[zoekt-webserver<br/>:6070]
    end

    F[Express Server<br/>:3001] -->|queries| E
    F -->|reads| G[services.yaml<br/>Service Registry]
    H[Browser UI] -->|REST API| F
```

### How It Works

1. **Zoekt Indexer** mirrors your GitHub repos and builds a trigram-based search index every 5 minutes.
2. **Zoekt Web Server** exposes a fast search API over the index on port `6070`.
3. **Express Server** acts as a unified backend — proxying code search to Zoekt, enriching results with service metadata from `services.yaml`, and serving the frontend.
4. **Browser UI** provides a single search bar with keyboard-driven navigation and instant results.

---

## 📋 Prerequisites

| Requirement | Version |
|---|---|
| **Docker** & Docker Compose | Latest |
| **Node.js** | ≥ 18.0.0 |
| **GitHub PAT** | `repo` scope (for private repos) |

---

## 🚀 Quick Start

```bash
# 1. Clone the repository
git clone https://github.com/your-username/UniversalSearchTool.git
cd UniversalSearchTool

# 2. Configure environment
cp .env.example .env
# Edit .env with your GitHub token and username

# 3. Start Zoekt (indexer + web server)
npm run zoekt:up

# 4. Install Node.js dependencies
npm install

# 5. Start the dev server
npm run dev
```

The application will be available at **http://localhost:3001**.

> **Note:** The first indexing pass may take a few minutes depending on how many repos you have. You can monitor progress with `npm run zoekt:logs`.

---

## ⚙️ Configuration

### Environment Variables

| Variable | Required | Description |
|---|---|---|
| `GITHUB_TOKEN` | ✅ | GitHub Personal Access Token with `repo` scope |
| `GITHUB_USER` | ✅* | Your GitHub username (for indexing personal repos) |
| `GITHUB_ORG` | ✅* | GitHub organization name (for indexing org repos) |
| `ZOEKT_HOST` | ❌ | Zoekt server URL (default: `http://localhost:6070`) |
| `PORT` | ❌ | Express server port (default: `3001`) |
| `NODE_ENV` | ❌ | Environment mode (default: `development`) |

> *Provide either `GITHUB_USER` or `GITHUB_ORG`. If `GITHUB_ORG` is set, it takes precedence.

### Service Registry (`data/services.yaml`)

Add your internal services to `data/services.yaml` for service discovery. Each entry supports:

```yaml
my-service:
  display_name: My Service
  description: What the service does
  repos:
    - my-service-repo
    - my-service-lib
  tools:
    pipeline: https://jenkins.internal/job/my-service/
    monitoring: https://dynatrace.internal/entity/SERVICE-my-svc
    logging: https://splunk.internal/app/search?q=index%3Dmy-service
    platform: https://console.cloud.google.com/kubernetes/workload?project=my-project
    dashboard: https://grafana.internal/d/my-service
  tags:
    - keyword1
    - keyword2
  team: Team Name
  slack: "#team-channel"
```

The registry is watched for changes and reloaded automatically — no restart required.

---

## 📡 API Endpoints

### Code Search

```
GET /api/search?q=<query>&num=<limit>
```

Search across all indexed repositories. Returns matching files with line-level context.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `q` | string | — | Search query (supports regex) |
| `num` | number | `50` | Max number of results |

### Service Discovery

```
GET /api/services?q=<query>
```

Fuzzy search over the service registry. Returns matching services with their tooling links.

### Health Check

```
GET /api/health
```

Returns server and Zoekt connectivity status.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `/` or `Cmd+K` | Focus the search bar |
| `↑` / `↓` | Navigate search results |
| `Enter` | Open selected result |
| `Tab` | Switch between Code and Services tabs |
| `Esc` | Clear search / close overlay |

---

## 🗂️ Project Structure

```
UniversalSearchTool/
├── docker-compose.yaml    # Zoekt indexer + web server
├── package.json           # Node.js dependencies & scripts
├── .env.example           # Environment variable template
├── data/
│   └── services.yaml      # Service registry
├── server/
│   └── index.js           # Express API server
└── public/
    └── index.html         # Frontend UI
```

---

## 🛠️ NPM Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the dev server with auto-reload |
| `npm start` | Start the production server |
| `npm run zoekt:up` | Start Zoekt containers in the background |
| `npm run zoekt:down` | Stop Zoekt containers |
| `npm run zoekt:logs` | Tail Zoekt container logs |

---

## 📝 License

MIT © 2026
