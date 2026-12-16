---
name: wms-module-upgrade
description: Systematic checklist to modernize, automate, and polish any WMS module (WH-01 through WH-15 and floor domains).
---

# WMS Module Upgrade Checklist

Apply these 6 checks when upgrading any module:

1. **Context Sync:** Wire `useWarehouse()` / `useSyncedWarehouse()` and `useClientContext()` so header selections auto-filter and pre-fill forms.
2. **Zero Manual UUIDs:** Replace every raw ID `<Input>` with the matching `EntityLookups` picker.
3. **Smart Automation:** Auto-suggest source bins from `listInventoryBalances`, pre-fill defaults, and add one-click setup/fix actions for blockers.
4. **Ant Design UI & Pure CSS:** Replace inline `style={{...}}` blocks and unstyled utility classes with `.wk-*` / `.ops-*` classes in `polished-ui.css` / `scan.css`.
5. **Guidance & Handheld Parity:** Verify `guidance.evaluators.ts` surfaces the module's blockers/next steps and `scan-web` supports the floor workflow.
6. **Verify:** Run `wms-verify` on all touched workspaces.
