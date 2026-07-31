import asyncio

# Tell ComfyUI to serve files from ./web at /extensions/comfyui_sync_queue/
WEB_DIRECTORY = "./web"

# ---------------------------------------------------------------------------
# HTTP endpoints
# ---------------------------------------------------------------------------
try:
    from server import PromptServer
    from aiohttp import web as _aio_web

    @PromptServer.instance.routes.post("/sync_queue/trigger")
    async def _sync_queue_trigger(request):
        """Push a trigger event to every browser connected to this ComfyUI."""
        try:
            body = await request.json()
        except Exception:
            body = {}
        toggle_sync = bool(body.get("toggle_sync", False))
        await PromptServer.instance.send("sync_queue_trigger", {"toggle_sync": toggle_sync})
        return _aio_web.Response(
            text='{"status":"triggered"}',
            content_type="application/json",
            headers={"Access-Control-Allow-Origin": "*"},
        )

    @PromptServer.instance.routes.post("/sync_queue/forward_trigger")
    async def _sync_queue_forward_trigger(request):
        """
        Called by the local browser's Sync Queue button.
        Fans out trigger requests to each remote ComfyUI server-side (Python →
        Python) so there are no CORS issues regardless of the remote machine's
        configuration.
        """
        import aiohttp as _aiohttp

        data = await request.json()
        targets = data.get("targets", [])
        toggle_sync = bool(data.get("toggle_sync", False))

        async def _poke(session, url):
            if not url.startswith(("http://", "https://")):
                url = "http://" + url
            endpoint = url.rstrip("/") + "/sync_queue/trigger"
            try:
                async with session.post(
                    endpoint,
                    json={"toggle_sync": toggle_sync},
                    timeout=_aiohttp.ClientTimeout(total=5),
                ) as resp:
                    print(f"[SyncQueue] Triggered {url} → HTTP {resp.status}")
            except Exception as exc:
                print(f"[SyncQueue] Could not reach {url}: {exc}")

        async with _aiohttp.ClientSession() as session:
            await asyncio.gather(*[_poke(session, t) for t in targets])

        return _aio_web.json_response({"status": "ok"})

    print("[SyncQueue] Endpoints registered: /sync_queue/trigger, /sync_queue/forward_trigger")

except Exception as _e:
    print(f"[SyncQueue] Warning: could not register endpoints: {_e}")


NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}
