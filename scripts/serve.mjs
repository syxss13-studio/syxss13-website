// Local preview server: node scripts/serve.mjs  (default port 8787)
import worker from "../src/worker.js";
import http from "node:http";

const port = Number(process.env.PORT || 8787);
http.createServer(async (req, res) => {
  const r = await worker.fetch(new Request("https://syxss13.com" + req.url, { method: req.method }));
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(port, () => console.log(`Preview: http://localhost:${port}/`));
