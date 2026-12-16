import fs from 'node:fs';
import path from 'node:path';

/**
 * Sincroniza os contratos puros de eventos (`packages/shared-events/src/index.ts`)
 * e a blindagem HTTP transversal (`packages/shared-events/src/httpHardening.ts`)
 * para dentro de cada microsservico em `services/*`, garantindo que cada container
 * seja 100% autocontido e possa ser compilado com contexto de build isolado
 * (ex.: Easypanel com Build Path = `/services/<nome-do-servico>`).
 */

const ROOT_DIR = process.cwd();
const SERVICES_DIR = path.join(ROOT_DIR, 'services');
const SHARED_EVENTS_SRC = path.join(ROOT_DIR, 'packages/shared-events/src/index.ts');
const SHARED_HARDENING_SRC = path.join(ROOT_DIR, 'packages/shared-events/src/httpHardening.ts');

const EVENTS_BANNER = `// ==============================================================================\n// ARQUIVO AUTOCONTIDO DE CONTRATOS DE EVENTOS (SINCRONIZADO VIA npm run sync:services)\n// Desacoplado de packages/shared-events para deploy Docker isolado (Easypanel).\n// ==============================================================================\n\n`;

const HARDENING_BANNER = `// ==============================================================================\n// ARQUIVO AUTOCONTIDO DE BLINDAGEM HTTP (SINCRONIZADO VIA npm run sync:services)\n// Desacoplado de packages/shared-events para deploy Docker isolado (Easypanel).\n// ==============================================================================\n\n`;

const eventsContent = EVENTS_BANNER + fs.readFileSync(SHARED_EVENTS_SRC, 'utf-8');
const hardeningContent = HARDENING_BANNER + fs.readFileSync(SHARED_HARDENING_SRC, 'utf-8');

const serviceDirs = fs
  .readdirSync(SERVICES_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

for (const svcName of serviceDirs) {
  const svcRoot = path.join(SERVICES_DIR, svcName);
  const contractsDir = path.join(svcRoot, 'src', 'contracts');
  const infraDir = path.join(svcRoot, 'src', 'infra');

  fs.mkdirSync(contractsDir, { recursive: true });
  fs.mkdirSync(infraDir, { recursive: true });

  fs.writeFileSync(path.join(contractsDir, 'events.ts'), eventsContent, 'utf-8');
  fs.writeFileSync(path.join(infraDir, 'httpHardening.ts'), hardeningContent, 'utf-8');
}

console.log(
  `[sync-service-contracts] Contratos locais e blindagem HTTP sincronizados em ${serviceDirs.length} microsservicos: ${serviceDirs.join(', ')}`
);
