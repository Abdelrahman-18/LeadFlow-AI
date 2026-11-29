# LeadFlow AI — Agentic B2B Sales & Revenue Operations Platform

<p align="left">
  <a href="https://lead-flow-ai-eosin.vercel.app">
    <img src="https://img.shields.io/badge/Live_Demo-Vercel-000000?style=flat-square&logo=vercel&logoColor=white" alt="Live Demo" />
  </a>
  <img src="https://img.shields.io/badge/React-18.2-111827?style=flat-square&logo=react&logoColor=61DAFB" alt="React 18" />
  <img src="https://img.shields.io/badge/Node.js-Express-111827?style=flat-square&logo=nodedotjs&logoColor=339933" alt="Node.js Express" />
  <img src="https://img.shields.io/badge/Prisma-PostgreSQL-111827?style=flat-square&logo=prisma&logoColor=3ECF8E" alt="Prisma PostgreSQL" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-Design_Tokens-111827?style=flat-square&logo=tailwindcss&logoColor=38BDF8" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/i18n-English_%7C_Arabic_(RTL)-111827?style=flat-square" alt="Bilingual EN/AR" />
</p>

**LeadFlow AI** is a full-stack, multi-tenant B2B Sales & Revenue Operations SaaS platform that embeds autonomous AI agents directly into daily revenue workflows—automating omnichannel lead scoring, RAG-grounded customer follow-ups, conversational SQL analytics, and sales strategy co-piloting while keeping managers in control via a **Human-in-the-Loop (HITL) Approvals Queue**.

**Live Deployment:** [https://lead-flow-ai-eosin.vercel.app](https://lead-flow-ai-eosin.vercel.app)

---

## Core Capabilities

- **Multi-Agent AI Orchestration:** Connects four specialized autonomous agents (Lead Intelligence, RAG Follow-Up Copywriter, Multi-Persona Sales Co-Pilots, and Schema-Aware SQL Analytics) through dedicated backend proxy routes.
- **Human-in-the-Loop (HITL) Autonomy & Approvals Queue:** Configurable organizational autonomy (`approval` vs. auto-dispatch) allowing sales managers to review, edit, approve, or reject high-risk AI actions (discounts, escalations, outbound follow-ups) with a live audit log.
- **Omnichannel Conversations Hub:** Webhook-driven customer messaging (Messenger, WhatsApp, Instagram, Telegram, Gmail) with real-time intent detection, sentiment analysis, buying-intent scoring (0–100), and one-click AI reply drafting.
- **Natural Language SQL & Sales Intelligence (`Recharts`):** Translates plain-English business queries into validated PostgreSQL queries and dynamically renders interactive conversion funnels, revenue breakdowns, and trend charts.
- **Enterprise Multi-Tenant Architecture:** Isolated tenant contexts (`Organization`, `OrganizationMember`, `Subscription`), Role-Based Access Control (`OWNER`, `ADMIN`, `MANAGER`, `SALES_REP`, `VIEWER`), and JWT session management.
- **Bilingual (English / Arabic RTL) Interface:** Full internationalization (`i18next`) with automatic layout direction switching and a custom dark/light CSS design-token system.

---

## System Architecture

```mermaid
flowchart TB
    subgraph Client["React 18 + Vite Frontend (Bilingual EN/AR)"]
        UI_Dash["Sales Intelligence Dashboard (Recharts)"]
        UI_Conv["Omnichannel Conversations Hub"]
        UI_HITL["Human-in-the-Loop Approvals Queue"]
        UI_CoPilot["Multi-Persona Sales Co-Pilots"]
        UI_SQL["Natural Language Analytics Bot"]
    end

    subgraph Server["Node.js / Express Backend & Tenant SDK"]
        Auth["JWT Auth + RBAC + Tenant Context Middleware"]
        Routes["/api/leadflow • /api/manager • /api/ai • /api/webhook"]
        Prisma["Prisma ORM Client"]
    end

    subgraph Agents["MicroMind Core Multi-Agent Orchestration"]
        A_Lead["Lead Intelligence Agent\n(0–100 Scoring, Intent & Sentiment)"]
        A_RAG["RAG Follow-Up Copywriter\n(Knowledge-Grounded Replies)"]
        A_CoPilot["Sales Co-Pilot Agents\n(Strategy, Objection Handling & Memory)"]
        A_SQL["Zero-Hallucination SQL Agent\n(NL → Validated SQL + Chart Config)"]
    end

    DB[("Supabase PostgreSQL\nMulti-Tenant Schema")]

    Client <-->|"REST API (Axios + JWT)"| Auth
    Auth --> Routes
    Routes <--> Prisma
    Prisma <--> DB
    Routes <-->|"Secure Proxy Routes"| A_Lead & A_RAG & A_CoPilot & A_SQL
```

---

## Multi-Agent System Breakdown

| Agent / Workflow | Role & Capabilities | Backend Route |
| :--- | :--- | :--- |
| **1. Lead Intelligence Agent** | Evaluates inbound customer messages in real time to extract intent (`Product Inquiry`, `Support`, `Complaint`), classify buying intent (`LOW` → `VERY_HIGH`), compute a `0–100` Lead Score, and estimate potential revenue. | `GET /api/leadflow/conversations/:id/lead-score`<br>`POST /api/webhook` |
| **2. RAG Follow-Up Copywriter** | Retrieves organization-specific product catalog, pricing, and policy entries (`KnowledgeItem`) to draft context-aware customer follow-ups tailored to conversation history. | `POST /api/leadflow/conversations/:id/send-message` |
| **3. Multi-Persona Sales Co-Pilots** | Interactive strategy workspace assisting reps with objection handling, deal negotiation playbooks, and proposal drafting using live lead and opportunity context. | `POST /api/leadflow/copilots/ask` |
| **4. Schema-Aware SQL Analytics Agent** | Zero-hallucination database agent that converts natural language business questions into read-only SQL queries and returns structured `chartData` (`bar`, `line`, `pie`). | `POST /api/leadflow/analytics/ask` |

---

## Human-in-the-Loop (HITL) Governance & Audit Trail

To balance autonomous speed with enterprise safety, LeadFlow AI enforces a structured approval lifecycle modeled via `AIAction` and `Approval` entities:

1. **Risk Classification:** Every autonomous recommendation is tagged with a `RiskLevel` (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`) and an action type (`auto_reply`, `send_discount`, `escalate`).
2. **Manager Approvals Queue (`/approvals`):** When `requiresApproval` is triggered (or the tenant is in `approval` autonomy mode), outbound messages enter `PENDING_APPROVAL` status.
3. **Review, Edit & Dispatch:** Managers inspect the exact input context the AI saw alongside its proposed output, and can approve, modify, or reject with a logged reason and timestamp.

---

## Multi-Tenant Database Schema (Prisma + PostgreSQL)

Defined in [`server/prisma/schema.prisma`](server/prisma/schema.prisma), the data layer models 17+ core entities across 4 domains:

- **Multi-Tenant SaaS & RBAC:** `Organization`, `OrganizationMember`, `User`, `Session`, `Subscription`, `Invitation`
- **Omnichannel CRM & Messaging:** `Customer`, `Conversation`, `Message` (supporting `MESSENGER`, `WHATSAPP`, `INSTAGRAM`, `TELEGRAM`, `GMAIL`)
- **Pipeline & Commerce:** `Lead`, `RevenueOpportunity`, `Product`, `Order`, `OrderItem`
- **AI Knowledge & Governance:** `KnowledgeItem`, `AIAction`, `Approval`, `ChatHistory`, `Dashboard`, `Report`

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, Vite 5, React Router 6, Tailwind CSS, Custom CSS Design-Token SDK, Recharts, Lucide Icons, `i18next` / `react-i18next`, Axios |
| **Backend** | Node.js, Express.js, JWT (`jsonwebtoken`), `bcrypt`, Custom Multi-Tenant Middleware (`tenantContext`, `roleGuard`, `quotaCheck`, `audit`) |
| **Database & ORM** | PostgreSQL (Supabase), Prisma ORM (`@prisma/client`) |
| **AI & Agents** | MicroMind Core Agentic Workflows, RAG Knowledge Base, Tool-Calling SQL Agent |
| **Deployment** | Vercel (Frontend & Serverless API) |

---

## Project Structure

```text
LeadFlow-AI/
├── client/                        # React 18 + Vite Frontend
│   ├── src/
│   │   ├── components/            # Layout, Sidebar, Header, Modals, Notifications
│   │   ├── context/               # AuthContext & Organization/Tenant state
│   │   ├── i18n/                  # English (en.json) & Arabic (ar.json) translations
│   │   ├── pages/                 # Dashboards, Conversations, Approvals, Copilots, Analytics
│   │   ├── sdk/                   # Reusable UI component library & CSS design tokens
│   │   └── services/              # Axios API clients (leadflowService, managerService, authService)
│   └── package.json
└── server/                        # Node.js + Express Backend
    ├── prisma/
    │   ├── schema.prisma          # Multi-tenant PostgreSQL schema
    │   └── seed.js                # Demo organization, leads, conversations & pipeline seeder
    ├── src/
    │   ├── routes/                # leadflow.js, manager.js, ai.js, webhook.js, auth.js
    │   ├── sdk/                   # Controllers, tenant/RBAC middleware, audit & SQL services
    │   └── index.js               # Express entry point
    └── package.json
```

---

## Local Development Setup

### 1. Clone & Install Dependencies

```bash
git clone https://github.com/Abdelrahman-18/LeadFlow-AI.git
cd LeadFlow-AI

# Install backend dependencies
cd server
npm install

# Install frontend dependencies
cd ../client
npm install
```

### 2. Configure Environment Variables

Create `server/.env`:

```env
DATABASE_URL="postgresql://user:password@localhost:5432/leadflow?schema=public"
JWT_SECRET="your-64-char-jwt-secret"
JWT_EXPIRES_IN="7d"

# MicroMind Core Agent Endpoints
AI_API_URL="https://core.aimicromind.com"
AI_API_KEY="your-api-key"
AI_LEAD_DB_CHATFLOW_ID="your-sql-agent-id"
AI_LEAD_INTELLIGENCE_CHATFLOW_ID="your-lead-scoring-agent-id"
AI_FOLLOWUP_COPYWRITER_CHATFLOW_ID="your-rag-copywriter-agent-id"
AI_COPILOTS_CHATFLOW_ID="your-sales-copilot-agent-id"

PORT=3000
NODE_ENV=development
```

Create `client/.env`:

```env
VITE_API_URL=http://localhost:3000
```

### 3. Initialize Database & Run

```bash
# In server/
npx prisma generate
npx prisma db push
npx prisma db seed
npm run dev

# In a second terminal (client/)
npm run dev
```

Open `http://localhost:5173` (or explore the [Live Vercel Deployment](https://lead-flow-ai-eosin.vercel.app)).

---

## License

Released under the [Apache 2.0 License](LICENSE).
