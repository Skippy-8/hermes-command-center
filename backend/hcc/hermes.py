"""Running the hermes CLI: a trimmed environment and a no-shell subprocess helper."""

from __future__ import annotations

import asyncio
import os
import signal

from . import settings

_INHERIT = ("HOME", "LOGNAME", "USER", "PATH", "SHELL", "TERM", "LANG", "LC_ALL", "TMPDIR")


def env() -> dict[str, str]:
    """Hermes loads its own ~/.hermes/.env; the bridge's environment is not passed through."""
    e = {k: os.environ[k] for k in _INHERIT if k in os.environ}
    e["NO_COLOR"] = "1"
    return e


async def cli(*args: str, timeout: float = 30.0) -> tuple[int, str, str]:
    proc = await asyncio.create_subprocess_exec(
        settings.HERMES_BIN, *args,
        stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        env=env(), start_new_session=True,
    )
    try:
        out, err = await asyncio.wait_for(proc.communicate(), timeout)
    except TimeoutError:
        try:
            os.killpg(proc.pid, signal.SIGKILL)  # the whole group: hermes spawns helpers
        except ProcessLookupError:
            pass
        await proc.wait()
        raise
    return proc.returncode or 0, out.decode(errors="replace"), err.decode(errors="replace")
