---
name: crypto-web3-fintech-ui-ux
description: UI/UX design guidelines for crypto, Web3, and fintech startup products covering institutional minimalism, tabular monospace data hierarchy, wallet state machines, human-readable transaction previews, and 4-stage swap lifecycles.
---

# Crypto, Web3 & Fintech UI/UX Design Skill

## 1. Core Philosophy
- **Trust & Precision First:** Ambiguity in capital tools is a risk. Display exact slippage bounds, fee rates, effective liquidity adjustments, and truncated addresses with full-string copy affordances.
- **Progressive Disclosure:** Keep primary surfaces clean (summary KPIs + high-density table). Reveal deep pool fragmentation, OHLCV bands, recent trades, and execution steps in focused drawers.
- **Institutional Minimalism:** Deep obsidian/slate canvases (`#090B0F` / `#0F131A`), razor-thin 1px borders, zero neon/cyberpunk clutter, and strictly semantic colors (emerald/teal for realizable liquidity, amber for thin depth, crimson for loss/illiquidity).

## 2. Typography & Tabular Discipline
- Pair expressive display typography (`Bricolage Grotesque`) with crisp body copy (`Public Sans`) and tabular monospace (`JetBrains Mono`, `tabular-nums`) for every balance, price, TVL, slippage %, and address.

## 3. Crypto UX Standards
- **Embedded Interactive Hero Widget:** Let visitors test real math/routing immediately in the landing hero before connecting a wallet.
- **Copy-to-Clipboard Affordances:** Truncate addresses cleanly (`6…4` or `4…4`) with full hover tooltip and instant 2-second checkmark feedback on copy.
- **Human-Readable Execution Previews:** Translate raw base-unit quotes into plain-English outcomes (`Swap X TOKEN for ~$Y USDC · Z% impact`).
- **4-Stage Transaction Lifecycle:** Explicitly surface `Quote Check → Build Unsigned Tx → Wallet Signature → Broadcast & Explorer Link`.
