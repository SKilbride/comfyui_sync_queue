# comfyui_sync_queue

A ComfyUI custom node that lets you queue a workflow on multiple ComfyUI instances simultaneously — useful for multi-GPU setups where each GPU runs its own ComfyUI server.

## How it works

Installing this node on every ComfyUI instance adds a **⚡ Sync Queue** button next to the normal Queue button. When clicked, it:

1. Queues the current workflow on **this** machine
2. Sends a trigger to every configured remote ComfyUI instance, causing each to queue its own currently-loaded workflow

The trigger is relayed server-to-server (Python → Python) to avoid CORS issues between machines.

Each instance also listens for incoming trigger signals over WebSocket, so it queues itself when the master fires.

## Installation

Clone this repo into your ComfyUI `custom_nodes` directory:

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/SKilbride/comfyui_sync_queue.git
```

Restart ComfyUI. Repeat on every machine you want to sync.

## Configuration

Open **Settings › Sync Queue › Sync Target URLs** and enter a comma-separated list of the other ComfyUI instances:

```
192.168.1.50:8188, 192.168.1.51:8188
```

`http://` is optional. Only the machine you click the button on needs targets configured — the others just need the extension installed to receive triggers.

## Usage

| Action | How |
|---|---|
| Sync queue all instances | Click **⚡ Sync Queue** in the toolbar |
| Keyboard shortcut | `Ctrl+Shift+Q` |
| Menu | **Workflow › Sync Queue All** |

## Optional: Toggle Sync Node

Enable **Settings › Sync Queue › Toggle 'Sync' Node After Queue** to automatically flip the first boolean widget on any node titled `Sync` after each queue event — on both the local machine and all remotes. Useful for workflows that use a boolean toggle to alternate between two generation paths.

## API endpoints

This node registers two HTTP endpoints on each ComfyUI server:

- `POST /sync_queue/trigger` — triggers a local queue event (called by remote masters)
- `POST /sync_queue/forward_trigger` — fans out trigger requests to a list of target URLs (called by the browser to avoid CORS)
