import { buildApp } from './app.ts';

const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? '127.0.0.1';

const app = buildApp();

app.listen({ port, host }).then(
  (address) => console.log(`server listening on ${address}`),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
