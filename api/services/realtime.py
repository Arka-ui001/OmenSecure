"""Lightweight Server-Sent Events (SSE) broadcaster for real-time journey updates."""

import asyncio
import json
from collections import defaultdict
from typing import Any


class JourneyEventBus:
    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[str]]] = defaultdict(set)
        self._loop: asyncio.AbstractEventLoop | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def subscribe(self, journey_id: str) -> asyncio.Queue[str]:
        queue: asyncio.Queue[str] = asyncio.Queue(maxsize=64)
        self._subscribers[journey_id].add(queue)
        return queue

    def unsubscribe(self, journey_id: str, queue: asyncio.Queue[str]) -> None:
        subs = self._subscribers.get(journey_id)
        if subs and queue in subs:
            subs.remove(queue)
            if not subs:
                self._subscribers.pop(journey_id, None)

    def publish(self, journey_id: str, event_name: str, payload: dict[str, Any]) -> None:
        subs = self._subscribers.get(journey_id)
        if not subs:
            return
        msg = f"event: {event_name}\ndata: {json.dumps(payload)}\n\n"

        def _enqueue() -> None:
            for q in list(subs):
                try:
                    q.put_nowait(msg)
                except asyncio.QueueFull:
                    pass

        try:
            running = asyncio.get_running_loop()
            running.call_soon(_enqueue)
        except RuntimeError:
            if self._loop and self._loop.is_running():
                self._loop.call_soon_threadsafe(_enqueue)


event_bus = JourneyEventBus()
