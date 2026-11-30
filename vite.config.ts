import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/** Local dev bridge so POST /api/assistant runs api/assistant.ts using .env.local */
function localAssistantApiPlugin(geminiKey: string): Plugin {
  return {
    name: 'local-assistant-api',
    configureServer(server) {
      server.middlewares.use('/api/assistant', async (req, res, next) => {
        if (req.method !== 'POST') return next();
        try {
          if (geminiKey && !process.env.GEMINI_API_KEY) {
            process.env.GEMINI_API_KEY = geminiKey;
          }
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const rawBody = Buffer.concat(chunks).toString('utf8');
          const mod = await server.ssrLoadModule('/api/assistant.ts');
          const fakeReq = {
            method: req.method,
            headers: req.headers,
            socket: req.socket,
            body: rawBody ? JSON.parse(rawBody) : {},
          };
          const fakeRes = {
            statusCode: 200,
            status(code: number) {
              this.statusCode = code;
              return this;
            },
            json(payload: unknown) {
              res.statusCode = this.statusCode;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(payload));
            },
          };
          await mod.default(fakeReq, fakeRes);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: String(err) }));
        }
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), localAssistantApiPlugin(env.GEMINI_API_KEY || '')],
    build: {
      target: 'es2020',
      sourcemap: false,
      chunkSizeWarningLimit: 900,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'three-vendor', test: /node_modules[\\/](three|@react-three)[\\/]/ },
              { name: 'supabase-vendor', test: /node_modules[\\/]@supabase[\\/]/ },
              { name: 'react-vendor', test: /node_modules[\\/](react|react-dom)[\\/]/ },
            ],
          },
        },
      },
    },
  };
});
