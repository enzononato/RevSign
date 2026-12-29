// REVALLE (v.71): servidor de e-mail FALSO, só para os testes, na frente do Mailpit. O app fala com ele; o que ele aceita
// vai para o Mailpit. O modo é trocado por HTTP (/__program), para simular a queda, a volta, a senha recusada, a recusa de um
// destinatário e a conexão que cai no meio. Usuário e senha de teste (compose.test.yml); aceita qualquer um, menos no modo AUTH.
//
// Modos: UP (normal), REFUSED (a porta não atende), SILENT (atende e não fala nada), AUTH (recusa a senha com 535), DROP (cai
// depois de receber a mensagem, sem responder). `reject`: endereços recusados com 550. `delayMs`: espera antes de aceitar.
import http from 'node:http';
import net from 'node:net';

const SMTP_PORT = 1025;
const HTTP_PORT = Number(process.env.FAKE_SMTP_HTTP_PORT ?? 8026);
const UPSTREAM = { host: process.env.FAKE_SMTP_UPSTREAM ?? 'mailpit', port: 1025 };

const initial = () => ({ mode: 'UP', reject: [], delayMs: 0 });
let state = initial();
let stats = { connections: 0, messages: [] };
const sockets = new Set();

/** Entrega ao Mailpit (uma conversa SMTP curta). */
const relay = ({ from, to, raw }) =>
  new Promise((resolve, reject) => {
    const steps = ['EHLO fake', `MAIL FROM:<${from}>`, ...to.map((email) => `RCPT TO:<${email}>`), 'DATA', raw, 'QUIT'];
    const socket = net.connect(UPSTREAM);
    let buffer = '';

    socket.setEncoding('utf8');
    socket.on('error', reject);
    socket.on('close', () => resolve());
    socket.on('data', (chunk) => {
      buffer += chunk;

      const last = buffer.split('\r\n').at(-2) ?? '';

      if (!buffer.endsWith('\r\n') || !/^\d{3} /.test(last)) {
        return;
      }

      buffer = '';

      if (/^[45]/.test(last)) {
        socket.destroy();
        reject(new Error(last));

        return;
      }

      const next = steps.shift();

      if (next !== undefined) {
        socket.write(next === raw ? `${raw}\r\n.\r\n` : `${next}\r\n`);
      }
    });
  });

const onConnection = (socket) => {
  stats.connections += 1;
  sockets.add(socket);
  socket.on('close', () => sockets.delete(socket));
  socket.on('error', () => {});

  if (state.mode === 'SILENT') {
    return;
  }

  let buffer = '';
  let receiving = false;
  let mail = { from: '', to: [] };
  let loginSteps = 0;
  const say = (line) => socket.writable && socket.write(`${line}\r\n`);
  const authResult = () =>
    say(state.mode === 'AUTH' ? '535 5.7.8 Authentication credentials invalid' : '235 2.7.0 Accepted');

  const receive = async (raw) => {
    const current = mail;

    mail = { from: '', to: [] };
    stats.messages.push({ to: current.to, mode: state.mode });

    if (state.mode === 'DROP') {
      socket.destroy();

      return;
    }

    if (state.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, state.delayMs));
    }

    try {
      await relay({ ...current, raw });
      say('250 2.0.0 OK');
    } catch {
      say('451 4.3.0 Relay failed');
    }
  };

  const command = (line) => {
    const verb = line.slice(0, 4).toUpperCase();

    if (loginSteps > 0) {
      loginSteps -= 1;

      return loginSteps === 0 ? authResult() : say('334 UGFzc3dvcmQ6');
    }

    if (verb === 'EHLO') {
      return say('250-fake-smtp\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME');
    }

    if (verb === 'AUTH') {
      if (/^AUTH LOGIN/i.test(line)) {
        loginSteps = line.trim().split(' ').length > 2 ? 1 : 2;

        return say(loginSteps === 1 ? '334 UGFzc3dvcmQ6' : '334 VXNlcm5hbWU6');
      }

      return authResult();
    }

    if (verb === 'MAIL') {
      mail = { from: line.match(/<([^>]*)>/)?.[1] ?? '', to: [] };

      return say('250 2.1.0 OK');
    }

    if (verb === 'RCPT') {
      const email = line.match(/<([^>]*)>/)?.[1] ?? '';

      if (state.reject.some((item) => item.toLowerCase() === email.toLowerCase())) {
        return say('550 5.1.1 User unknown');
      }

      mail.to.push(email);

      return say('250 2.1.5 OK');
    }

    if (verb === 'DATA') {
      receiving = true;

      return say('354 Go ahead');
    }

    if (verb === 'QUIT') {
      say('221 2.0.0 Bye');

      return socket.end();
    }

    return say('250 2.0.0 OK');
  };

  socket.on('data', (chunk) => {
    // latin1: cada byte continua um byte ao repassar.
    buffer += chunk.toString('latin1');

    for (;;) {
      const mark = receiving ? '\r\n.\r\n' : '\r\n';
      const end = buffer.indexOf(mark);

      if (end === -1) {
        return;
      }

      const part = buffer.slice(0, end);

      buffer = buffer.slice(end + mark.length);

      if (receiving) {
        receiving = false;
        void receive(Buffer.from(part, 'latin1').toString('utf8'));
      } else {
        command(part);
      }
    }
  });

  say('220 fake-smtp ESMTP');
};

const smtp = net.createServer(onConnection);
const listen = () => new Promise((resolve) => (smtp.listening ? resolve() : smtp.listen(SMTP_PORT, resolve)));
const stop = () => new Promise((resolve) => (smtp.listening ? smtp.close(resolve) : resolve()));

const program = async (next) => {
  state = { ...initial(), ...next };

  // As conexões abertas ficam guardadas no app (pool): troca de modo derruba todas.
  const closing = state.mode === 'REFUSED' ? stop() : Promise.resolve();

  for (const socket of sockets) {
    socket.destroy();
  }

  await closing;

  if (state.mode !== 'REFUSED') {
    await listen();
  }
};

const readBody = async (req) => {
  let body = '';

  for await (const chunk of req) {
    body += chunk;
  }

  return body ? JSON.parse(body) : {};
};

await listen();

http
  .createServer(async (req, res) => {
    if (req.url === '/__program' && req.method === 'POST') {
      await program(await readBody(req));
    } else if (req.url === '/__reset' && req.method === 'POST') {
      stats = { connections: 0, messages: [] };
    }

    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ...state, ...stats }));
  })
  .listen(HTTP_PORT, () => console.log('fake-smtp pronto'));
