"""SSH to this server through its own tunnel (door.ts /v1/ssh/NUMBER, ssh.mjs on the Mac): a socket with this server's ssh
pass carried to sshd, which asks for the key as ever. A service of its own, so a server whose farm_host.py doesn't start
can still be reached and mended. On loopback only."""
import asyncio
import hashlib
import hmac
import http
import os

from websockets.asyncio.server import serve

PASS = hmac.new(os.environ["RAEA_CLOUD_TOKEN"].encode(), b"ssh", hashlib.sha256).hexdigest()


def allowed(_, request):
    if not hmac.compare_digest(request.headers.get("authorization", ""), f"Bearer {PASS}"):
        return _.respond(http.HTTPStatus.UNAUTHORIZED, "token\n")


async def carry(ws):
    read, write = await asyncio.open_connection("127.0.0.1", 22)

    async def out():
        while piece := await read.read(1 << 16):
            await ws.send(piece)
        await ws.close()

    sending = asyncio.create_task(out())
    try:
        async for piece in ws:
            write.write(piece if isinstance(piece, bytes) else piece.encode())
            await write.drain()
    finally:
        sending.cancel()
        write.close()


async def main():
    async with serve(carry, "127.0.0.1", 8094, process_request=allowed, compression=None, max_size=1 << 20):
        await asyncio.get_running_loop().create_future()


if __name__ == "__main__":
    asyncio.run(main())
