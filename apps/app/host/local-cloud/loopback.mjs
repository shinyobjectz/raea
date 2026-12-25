// Preloaded into the agent server on the Mac (box.ts): a server listening on a port alone listens on 127.0.0.1, so the
// agent server is never reachable from the network (or met by macOS's firewall prompt). Its token stays the gate either way.
import net from "node:net"

const listen = net.Server.prototype.listen
net.Server.prototype.listen = function (...a) {
  if (typeof a[0] === "number" && (a.length === 1 || typeof a[1] === "function")) a.splice(1, 0, "127.0.0.1")
  return listen.apply(this, a)
}

// The agent server ends with the host that started it (RAEA_BOX_PARENT, box.ts). A host stopped with SIGKILL, or one whose own
// close didn't reach the agent server, left it running with no parent on the same workspace, a new one beside it at each start
// (11-26: three on one Mac). Every two seconds: when the host is gone, the agent server is asked to stop as a SIGTERM would ask
// it (its agents stopped too), and it goes for good five seconds later.
const parent = Number(process.env.RAEA_BOX_PARENT)
if (parent > 1) {
  const gone = () => {
    if (process.ppid !== parent) return true
    try {
      process.kill(parent, 0)
      return false
    } catch (e) {
      return e.code === "ESRCH"
    }
  }
  const watch = setInterval(() => {
    if (!gone()) return
    clearInterval(watch)
    console.log(`raea agent server: its host (${parent}) is gone; stopping`)
    setTimeout(() => process.exit(0), 5000).unref()
    if (process.listenerCount("SIGTERM")) process.emit("SIGTERM", "SIGTERM")
    else process.exit(0)
  }, 2000)
  watch.unref()
}
