/**
 * Sync Queue — ComfyUI frontend extension
 *
 * Adds a "⚡ Sync Queue" button next to ComfyUI's existing Queue button.
 * When clicked it:
 *   1. Queues the current workflow on THIS machine
 *   2. Simultaneously POSTs /sync_queue/trigger to every configured
 *      remote ComfyUI instance, causing each of them to queue their own
 *      currently-loaded workflow.
 *
 * On every machine, this extension also listens for the trigger signal
 * from the server (pushed via WebSocket) so that remote instances queue
 * themselves when the master fires.
 *
 * Configuration: Settings › Sync Queue › Sync Target URLs
 *   Comma-separated list of remote ComfyUI URLs, e.g.:
 *     http://192.168.1.50:8188, http://192.168.1.51:8188
 */

import { app } from "../../../scripts/app.js";
import { api } from "../../../scripts/api.js";

const SETTING_ID        = "SyncQueue.SyncTargets";
const TOGGLE_SETTING_ID = "SyncQueue.ToggleSyncNode";
const COMMAND_ID        = "SyncQueue.SyncQueueAll";

// ---------------------------------------------------------------------------
// Core actions
// ---------------------------------------------------------------------------

/** Queue the workflow on this ComfyUI instance. */
async function triggerLocal() {
    // Prefer clicking the real queue button so all its own side-effects fire.
    const queueBtn = document.querySelector('[data-testid="queue-button"]');
    if (queueBtn) {
        queueBtn.click();
        return;
    }
    // Fallback for older builds that kept app.queuePrompt()
    if (typeof app.queuePrompt === "function") {
        await app.queuePrompt(0, 1);
        return;
    }
    console.warn("[SyncQueue] Could not locate queue button — local queue skipped");
}

/**
 * Ask the LOCAL ComfyUI server to fan out trigger requests to all remote
 * targets. Server-to-server requests have no CORS restrictions.
 * @param {string[]} targets
 * @param {boolean} toggleSync - when true, remotes will also toggle their "Sync" node
 */
async function triggerRemotes(targets, toggleSync = false) {
    if (targets.length === 0) return;
    try {
        const res = await fetch("/sync_queue/forward_trigger", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ targets, toggle_sync: toggleSync }),
        });
        if (!res.ok) {
            console.warn(`[SyncQueue] forward_trigger returned HTTP ${res.status}`);
        }
    } catch (err) {
        console.warn("[SyncQueue] forward_trigger request failed:", err.message ?? err);
    }
}

/** Read the configured target list from settings. */
function getSyncTargets() {
    const raw = app.extensionManager?.setting?.get(SETTING_ID) ?? "";
    return raw.split(",").map(s => s.trim()).filter(Boolean);
}

/** Read the toggle-sync-node setting. */
function getSyncToggleEnabled() {
    return app.extensionManager?.setting?.get(TOGGLE_SETTING_ID) ?? false;
}

/**
 * Find the node titled "Sync" and flip its first boolean widget.
 * Called on both local and remote machines after queuing.
 */
function toggleSyncNode() {
    const nodes = app.graph?._nodes ?? [];
    const syncNode = nodes.find(n => n.title === "Sync");
    if (!syncNode) {
        console.warn("[SyncQueue] ToggleSyncNode: no node titled 'Sync' found in graph");
        return;
    }
    const boolWidget = syncNode.widgets?.find(w => typeof w.value === "boolean");
    if (!boolWidget) {
        console.warn("[SyncQueue] ToggleSyncNode: node 'Sync' has no boolean widget");
        return;
    }
    const prev = boolWidget.value;
    boolWidget.value = !prev;
    app.graph.setDirtyCanvas(true, true);
    console.log(`[SyncQueue] 'Sync' node toggled: ${prev} → ${boolWidget.value}`);
}

/** Master action: queue locally + trigger all configured remotes. */
async function syncQueueAll() {
    const targets = getSyncTargets();
    if (targets.length === 0) {
        alert(
            "[Sync Queue] No sync targets configured.\n\n" +
            "Add comma-separated target URLs under:\n" +
            "  Settings › Sync Queue › Sync Target URLs\n\n" +
            "Example: http://192.168.1.50:8188, http://192.168.1.51:8188"
        );
        return;
    }
    const toggleSync = getSyncToggleEnabled();
    console.log(`[SyncQueue] Firing local queue + ${targets.length} remote target(s)`);
    await Promise.all([
        triggerLocal(),
        triggerRemotes(targets, toggleSync),
    ]);
    if (toggleSync) {
        toggleSyncNode();
    }
}

// ---------------------------------------------------------------------------
// Toolbar button injection
// ---------------------------------------------------------------------------

function injectButton() {
    // Already injected — nothing to do.
    if (document.getElementById("sync-queue-btn")) return;

    const queueBtn = document.querySelector('[data-testid="queue-button"]');
    if (!queueBtn) {
        // Queue button not rendered yet; retry shortly.
        setTimeout(injectButton, 500);
        return;
    }

    const btn = document.createElement("button");
    btn.id    = "sync-queue-btn";
    btn.title = "Sync Queue: Queue this workflow and all configured remote ComfyUI instances simultaneously (Ctrl+Shift+Q)";
    btn.textContent = "⚡ Sync Queue";
    Object.assign(btn.style, {
        marginLeft:   "6px",
        padding:      "4px 10px",
        background:   "#2d6a4f",
        color:        "#fff",
        border:       "none",
        borderRadius: "4px",
        cursor:       "pointer",
        fontSize:     "12px",
        fontWeight:   "600",
        whiteSpace:   "nowrap",
        verticalAlign: "middle",
    });

    btn.addEventListener("click", async () => {
        btn.disabled = true;
        btn.textContent = "⏳ Syncing…";
        try {
            await syncQueueAll();
        } finally {
            btn.disabled = false;
            btn.textContent = "⚡ Sync Queue";
        }
    });

    queueBtn.parentElement.insertBefore(btn, queueBtn.nextSibling);

    // Re-inject if Vue re-renders the toolbar and removes our button.
    const observer = new MutationObserver(() => {
        if (!document.getElementById("sync-queue-btn")) {
            observer.disconnect();
            setTimeout(injectButton, 100);
        }
    });
    observer.observe(queueBtn.parentElement, { childList: true });
}

// ---------------------------------------------------------------------------
// Extension registration
// ---------------------------------------------------------------------------

app.registerExtension({
    name: "SyncQueue",

    // ── Settings ────────────────────────────────────────────────────────────
    settings: [
        {
            id:           SETTING_ID,
            name:         "Sync Target URLs",
            category:     ["Sync Queue", "Sync Queue", "Target URLs"],
            type:         "text",
            defaultValue: "",
            tooltip:
                "Comma-separated addresses of other ComfyUI instances to trigger simultaneously. " +
                "http:// is optional. Example: 192.168.1.50:8188, 192.168.1.51:8188",
        },
        {
            id:           TOGGLE_SETTING_ID,
            name:         "Toggle 'Sync' Node After Queue",
            category:     ["Sync Queue", "Sync Queue", "Toggle Sync Node"],
            type:         "boolean",
            defaultValue: false,
            tooltip:
                "When enabled, after queuing, any node titled 'Sync' will have its first " +
                "boolean widget toggled to the opposite value. Applies to both local and all remote machines.",
        },
    ],

    // ── Command (accessible from menu + keybinding) ──────────────────────
    commands: [
        {
            id:      COMMAND_ID,
            label:   "Sync Queue All",
            icon:    "pi pi-bolt",
            tooltip: "Queue this workflow and all configured remote instances simultaneously",
            function: syncQueueAll,
        },
    ],

    // ── Menu bar integration ─────────────────────────────────────────────
    menuCommands: [
        {
            path:     ["Workflow"],
            commands: [COMMAND_ID],
        },
    ],

    // ── Keyboard shortcut ────────────────────────────────────────────────
    keybindings: [
        {
            commandId: COMMAND_ID,
            combo:     { key: "q", ctrl: true, shift: true },
        },
    ],

    // ── Runtime setup ────────────────────────────────────────────────────
    async setup() {
        // Listen for the trigger signal pushed by a remote master machine.
        api.addEventListener("sync_queue_trigger", async (event) => {
            console.log("[SyncQueue] Remote trigger received — queueing workflow");
            await triggerLocal();
            if (event.detail?.toggle_sync) {
                toggleSyncNode();
            }
        });

        // Inject the visible toolbar button once the DOM is ready.
        injectButton();
    },
});
