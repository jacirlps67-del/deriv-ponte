const http = require('http');
const WebSocket = require('ws');

const PORT = process.env.PORT || 10000;
const server = http.createServer((req, res) => {
  res.writeHead(200);
  res.end('Ponte Deriv Ativa v2');
});

const wss = new WebSocket.Server({ server });

wss.on('connection', (client, req) => {
  const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '?app_id=354z419X9iIuk8VHFkJva';
  const upstream = new WebSocket('wss://ws.derivws.com/websockets/v3' + query, {
    perMessageDeflate: false,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    }
  });

  const fila = [];
  upstream.on('open', () => {
    while (fila.length > 0) upstream.send(fila.shift());
  });
  upstream.on('message', (data, isBinary) => {
    if (client.readyState === WebSocket.OPEN) client.send(isBinary ? data : data.toString());
  });
  upstream.on('close', (code, reason) => {
    if (client.readyState === WebSocket.OPEN) client.close(code || 1000, reason ? reason.toString() : '');
  });
  upstream.on('error', (err) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ error: { code: 'BRIDGE_ERROR', message: err.message } }));
      client.close(1011, err.message);
    }
  });

  client.on('message', (data, isBinary) => {
    const payload = isBinary ? data : data.toString();
    if (upstream.readyState === WebSocket.OPEN) upstream.send(payload);
    else fila.push(payload);
  });
  client.on('close', () => {
    if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) upstream.close();
  });
});

server.listen(PORT, () => console.log('Ponte v2 rodando na porta ' + PORT));
