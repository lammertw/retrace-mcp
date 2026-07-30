# MCP Registry Submissions — Phase 4 Checklist

This document outlines how to submit **retrace-mcp** to each MCP registry. All components are prepared and ready to submit.

---

## Pre-submission Verification

**✅ All items below are complete:**

- [x] Tool annotations added (title + readOnlyHint/destructiveHint) in `src/index.ts`
- [x] `manifest.json` created with tool list and configuration
- [x] Privacy Policy section added to `README.md`
- [x] `smithery.yaml` created for Smithery
- [x] MCPB bundle built: `retrace-mcp.mcpb` (14 MB)
- [x] Build verified: `npm run build` passes
- [x] Package published to npm at `retrace-mcp@1.0.3+`

---

## Registry Submission Instructions

### 1. **Smithery** (https://smithery.ai)

**Registry type:** Local MCPB or Remote HTTP (your choice)

**Option A: Submit as local MCPB bundle**

1. Go to [smithery.ai/new](https://smithery.ai/new) (or [Publish on Smithery](https://smithery.ai/servers/new))
2. Select **Local (MCPB Bundle)**
3. Upload `retrace-mcp.mcpb`
4. Fill in metadata:
   - **Server name:** Retrace
   - **Description:** AI work journal — automatic memory for coding agents. Local SQLite, zero config.
   - **Icon:** Upload from `docs/` if available (or skip)
   - **Repository:** https://github.com/lammertw/retrace-mcp
   - **Documentation:** https://github.com/lammertw/retrace-mcp#readme
   - **Categories:** Productivity, Memory
5. Complete publishing flow
6. After publication, go to **Settings → Verification** to mark as officially verified

**Option B: Submit as remote HTTP server (via npm)**

1. Go to [smithery.ai/new](https://smithery.ai/new)
2. Select **URL**
3. Enter server URL: `https://retrace-zeta.vercel.app/mcp` (cloud version)
4. Complete metadata and publishing flow

**Note:** For local bundles, Smithery will handle scanning and metadata extraction automatically.

---

### 2. **mcp.so** (https://mcp.so)

**Registry type:** Free (with review queue) or Paid ($39 one-time)

1. Go to [mcp.so/submit](https://mcp.so/submit)
2. Select **Free submission** or **Paid submission** (paid gets immediate publishing + featured placement)
3. Provide:
   - **Repository URL:** https://github.com/lammertw/retrace-mcp
   - **Name:** Retrace
   - **Description:** AI work journal — automatic memory for coding agents. Local SQLite, zero config.
   - **Category:** Memory & Knowledge
   - **Tags:** mcp, ai, journal, memory, sqlite, coding, agent
4. Submit
5. For free submissions, wait for review queue (typically 3-7 days)
6. For paid submissions, publish immediately

**Direct submission via GitHub:**

Alternatively, create a GitHub issue in [chatmcp/mcp-directory](https://github.com/chatmcp/mcp-directory/issues) with:

```markdown
**Title:** Add retrace-mcp to directory

**Repo:** https://github.com/lammertw/retrace-mcp
**Name:** Retrace
**Description:** AI work journal — automatic memory for coding agents
**Category:** Memory & Knowledge
**Type:** Local (MCPB)
```

---

### 3. **Glama** (https://glama.ai/mcp)

**Registry type:** Curated directory

1. Go to [glama.ai/mcp/servers](https://glama.ai/mcp/servers)
2. Click **Add Server** button
3. Fill in:
   - **Name:** Retrace
   - **URL/Repository:** https://github.com/lammertw/retrace-mcp
   - **Description:** AI work journal with local SQLite storage
   - **Category:** Productivity / Memory
   - **Type:** Local (MCPB)
4. Submit for curation review
5. Glama team will review and publish within 5-10 business days

---

### 4. **Anthropic Connectors Directory** (submission via Claude.ai)

**Important:** Anthropic's Connectors Directory prioritizes **remote MCP servers** over local MCPB. For local MCPB, use the desktop extension form instead.

**Option A: Submit as desktop extension (MCPB)**

1. Go to [clau.de/desktop-extention-submission](https://clau.de/desktop-extention-submission)
2. Fill in:
   - **Extension name:** Retrace
   - **Description:** Automatic work journal for coding agents. Stores all entries locally in SQLite.
   - **Repository:** https://github.com/lammertw/retrace-mcp
   - **Upload MCPB file:** `retrace-mcp.mcpb`
   - **Privacy policy URL:** https://retrace-zeta.vercel.app/privacy
3. Submit
4. Anthropic team reviews (typically 1-2 weeks)
5. Once approved, appears in Claude Desktop extensions

**Submission requirements (MCPB):**

- [x] All tools have `title` and `readOnlyHint`/`destructiveHint` annotations
- [x] Privacy policy URL provided
- [x] README with setup instructions
- [x] manifest.json with proper schema
- [x] MCPB bundle signed and valid

**Option B: Submit as remote connector**

If deploying a cloud MCP endpoint:

1. Your organization must be **Team or Enterprise** on Claude (required for admin settings)
2. Go to https://claude.ai/admin-settings/directory/submissions/new
3. Connect the remote server at `https://retrace-zeta.vercel.app/mcp`
4. Fill in listing details, test credentials, and use cases
5. Submit for review

---

### 5. **npm / NPX** (https://npmjs.com/package/retrace-mcp)

**Already done!** `retrace-mcp@1.0.3+` is published to npm.

Users can install with:

```bash
npm install -g retrace-mcp
# or
npx -y retrace-mcp
```

No further action needed. Monitor download metrics in npm dashboard.

---

## Submission Timeline

| Registry | Type | Timeline | Effort |
|----------|------|----------|--------|
| **npm** | Package | ✅ Published | Done |
| **Smithery** | MCPB or URL | 1-2 weeks | Easy UI |
| **mcp.so** | Free or Paid | Free: 3-7 days; Paid: Immediate | Copy-paste URL |
| **Glama** | Curated | 5-10 business days | Web form |
| **Anthropic** | Desktop Extension | 1-2 weeks | Web form + file upload |

---

## Success Metrics (Month 1-3)

Track progress in each registry:

| Metric | Target | How to measure |
|--------|--------|-----------------|
| **npm downloads** | 500+/week | https://npm-stat.com/charts.html?package=retrace-mcp |
| **GitHub stars** | 100+ | https://github.com/lammertw/retrace-mcp/stargazers |
| **Registry impressions** | Varies | Dashboard for each registry (impressions/clicks) |
| **Install friction** | <5% errors | Monitor GitHub issues for native dep failures |
| **User feedback** | Positive | GitHub issues + discord/community channels |

---

## Post-submission Tasks

After submissions go live:

1. **Monitor GitHub issues** — Respond to install problems, especially `better-sqlite3` native build issues on Linux
2. **Track downloads** — Check npm weekly download trends
3. **Update website** — Add registry badges / links to directory listings once live
4. **Collect feedback** — GitHub Discussions or Discord for early adopter input
5. **Iterate fast** — Ship bug fixes and UX improvements based on feedback
6. **Plan cloud upgrade path** — Once local adoption reaches 50+ weekly users, promote cloud features

---

## Notes

- **better-sqlite3 native deps:** Prebuilds are bundled for darwin-arm64, darwin-x64, linux-x64, and win32-x64. Users on other platforms may need to rebuild locally (handled by npm automatically).
- **MCPB size:** 14 MB (mostly node_modules). This is expected and normal for stdio servers.
- **Privacy first:** All copy emphasizes local storage and zero data collection.
- **Cloud upsell:** Positioning mentions cloud as optional upgrade for multi-device sync and dashboard, not as the default.

---

## Questions?

Refer to each registry's documentation:

- [Smithery Docs](https://smithery.ai/docs/build/publish)
- [mcp.so Submit](https://mcp.so/submit)
- [Glama MCP](https://glama.ai/mcp)
- [Anthropic Connectors](https://claude.com/docs/connectors/building/submission)
- [MCPB Spec](https://github.com/modelcontextprotocol/mcpb)
