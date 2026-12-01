# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: people who run their own Docker homelab and need to check its health, maintain services, or troubleshoot a problem. Secondary: administrators of small Docker VPS deployments.

## Product Purpose

Server Manager (Homelab Dashboard) puts routine server administration in the browser so operators do not need to start an SSH session for everyday work. Success means they can understand the state of their server and complete routine maintenance from the dashboard.

## Positioning

One panel connects host metrics, Docker administration, app installation from Compose templates, Caddy domain routing, and backups. The goal is to let operators go from checking server health to managing the affected service without switching tools.

## Operating Context

- Operators set up the panel and create the first administrator account from a controlled network.
- Docker Compose deployments can run on a local server or VPS; the repository also includes an Azure VM deployment recipe. LAN-only and domain-based deployments are documented.
- When a service needs investigation, operators can inspect its Docker logs or open its browser terminal. Routine work should not require SSH, but the panel does not aim to replace every host-level task.

## Capabilities and Constraints

- The dashboard shows live and historical CPU, memory, disk, and network metrics.
- Docker workflows cover container lifecycle actions, logs, terminal access, Compose and environment configuration, volumes, and networks.
- Marketplace installs services from Docker Compose templates. Domains manages Caddy reverse-proxy routes and HTTPS where configured.
- Backup supports creating and restoring archives. Account security supports TOTP two-factor authentication.
- Product name: **Server Manager**. The web app presents itself as **Homelab Dashboard**. The current interface is in English and the main repository documentation is in Polish; neither is a permanent language requirement.

## Evidence on Hand

- [README.md](README.md) documents supported workflows, deployment, and data migration.
- [Project documentation](docs/DOKUMENTACJA.md) describes the audience, scope, and operating model. [The web app routes](frontend/src/App.tsx) show which surfaces are present.

## Product Principles

1. Make server and service state easy to understand before an operator acts.
2. Keep routine maintenance in the browser while preserving access to Docker-specific details for troubleshooting.
3. Make the target, consequences, and outcome clear for operations that affect service availability, stored data, or network exposure.

## Accessibility & Inclusion

Project documentation identifies keyboard navigation, labeled controls, and readable contrast as goals. No specific WCAG conformance level is claimed.
