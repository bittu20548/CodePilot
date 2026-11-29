# CodePilot — AI Assistant & Repository-Aware Coding Agent

CodePilot is a full-stack AI-powered developer assistant designed to combine general AI conversations, programming assistance, repository intelligence, and controlled coding-agent workflows in one platform.

It helps developers understand codebases, explore project architecture, debug problems, generate code, and perform structured code changes with approval and test execution.

> **Project status:** Active development

---

## Overview

CodePilot aims to go beyond a traditional AI chatbot by combining LLM capabilities with repository-aware tools and controlled code execution.

### Core Features

- **General AI Assistant** — Answer general questions, explain concepts, and help with programming.
- **Coding Assistant** — Generate code, explain implementations, debug errors, and suggest solutions.
- **Repository Intelligence** — Analyze project structure, dependencies, entry points, imports, and source code.
- **Semantic Code Search** — Retrieve relevant code using embeddings and vector search.
- **AI Coding Agent** — Plan multi-file changes and prepare code modifications.
- **Approval-Based Editing** — Require approval before applying proposed changes.
- **Test & Repair Workflow** — Execute tests and support bounded repair attempts.
- **Docker Execution** — Run code and tests inside a controlled container environment.

---

## Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite |
| Styling | CSS |
| Backend | Node.js, TypeScript, Express.js |
| AI / LLM | Ollama, Qwen-family model |
| Database | PostgreSQL |
| ORM | Prisma |
| Vector Search | pgvector |
| Code Retrieval | Embeddings, semantic search, code chunking |
| Execution | Docker |
| API Testing | Postman |
| Version Control | Git, GitHub |

---

## System Architecture

```text
                    USER
                      |
                      v
                REACT FRONTEND
                      |
                      v
                 EXPRESS API
                      |
                      v
               INTENT CLASSIFIER
                      |
          +-----------+-----------+
          |           |           |
          v           v           v
      GENERAL     REPOSITORY   CODE CHANGE
       CHAT        ANALYSIS      AGENT
          |           |           |
          v           v           v
        OLLAMA     FILE SCANNER  CHANGE PLAN
                      |           |
                      v           v
                 REPOSITORY    PROPOSAL
                  ANALYZERS       |
                      |           v
                      v        APPROVAL
                  EMBEDDINGS      |
                      |           v
                      v        FILE EDITS
                POSTGRESQL        |
                 + PGVECTOR       v
                               DOCKER
                               TESTING
                                  |
                                  v
                            RESULT / REPAIR
```

---

## How It Works

### 1. Request Understanding

An intent classifier determines what the user wants before selecting the appropriate capability.

Supported intent categories:

- `general`
- `semantic_search`
- `code_change`
- `repository_analysis`
- `source_inspection`

### 2. Repository Intelligence

The repository analysis system can:

- Inspect project files and directory structures.
- Identify project types and configuration files.
- Analyze dependencies and entry points.
- Understand imports and exports.
- Build dependency relationships.
- Retrieve relevant code using semantic search.

### 3. AI Agent Workflow

The coding-agent workflow follows a controlled process:

1. Understand the requested change.
2. Analyze relevant source files.
3. Prepare an implementation plan.
4. Generate proposed changes.
5. Request user approval.
6. Apply approved changes.
7. Execute tests.
8. Attempt bounded repairs when appropriate.
9. Report results.

---

## Security and Reliability

CodePilot incorporates engineering safeguards such as:

- API-key authentication.
- API rate limiting.
- Workspace path validation.
- Protection against path traversal and symbolic-link escapes.
- Bounded agent tool execution.
- Request timeouts and cancellation.
- Docker execution limits and cleanup.
- Controlled file modifications.
- Graceful server shutdown.
- Structured application logging.

---

## Engineering Complexity

| Component | Complexity |
|---|---|
| Frontend application | Medium |
| Backend API | Medium–High |
| LLM integration | High |
| Repository analysis | High |
| Semantic retrieval | High |
| AI agent orchestration | Very High |
| Safe code execution | Very High |
| Production scalability | Very High |

**Estimated overall engineering complexity: 8/10.**

This is a qualitative estimate based on the system's architecture and engineering challenges, not a measured industry benchmark.

---

## Development Roadmap

- [x] Backend foundation and API integration
- [x] Local LLM integration
- [x] PostgreSQL and Prisma integration
- [x] Repository analysis tools
- [x] Semantic code retrieval foundation
- [x] Intent-based request routing
- [x] Approval-based code-change workflow
- [x] Docker execution safeguards
- [x] Backend reliability improvements
- [ ] Complete frontend experience
- [ ] Markdown and syntax-highlighted code rendering
- [ ] GitHub repository import
- [ ] Advanced conversation management
- [ ] Improved coding-agent evaluation
- [ ] Production deployment and scalability

---

## Getting Started

### Prerequisites

Install the following:

- Node.js
- npm
- Docker
- PostgreSQL
- Ollama

### Backend Setup

```bash
git clone https://github.com/YOUR_USERNAME/CodePilot.git

cd CodePilot

npm install
```

Configure your environment variables in `.env` according to the project's environment schema.

Run database migrations and generate the Prisma client using the project's configured scripts.

Start the backend:

```bash
npm run dev
```

### Frontend Setup

Open another terminal:

```bash
cd CodePilot/frontend

npm install

npm run dev
```

Open:

```text
http://localhost:5173
```

> Make sure PostgreSQL, Ollama, Docker, and the required environment configuration are available before using the corresponding features.

---

## Project Structure

```text
CodePilot/
│
├── frontend/          # React + TypeScript frontend
│
├── src/
│   ├── agent/         # Agent and intent logic
│   ├── config/        # Environment configuration
│   ├── retrieval/     # Repository retrieval
│   ├── routes/        # API routes
│   ├── security/      # Workspace security
│   ├── services/      # Application services
│   └── tools/         # Agent tools
│
├── prisma/            # Database schema
├── workspaces/        # Project workspaces
├── package.json
└── README.md
```

*This is a high-level structure; individual files and folders may change during development.*

---

## Future Vision

The long-term goal is to evolve Code