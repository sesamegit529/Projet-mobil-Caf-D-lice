const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const { loadEnv } = require('./env');

loadEnv();

const rootDir = path.join(__dirname, '..');
const expoBin = path.join(
  rootDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'expo.cmd' : 'expo',
);

const children = [];
const expoArgs = ['start'];
const apiUrl = getApiUrlForLan();
const expoEnv = {
  ...process.env,
  // Versions are checked explicitly with `npx expo install --check`.
  // Do not make Metro startup depend on Expo's API being reachable.
  EXPO_NO_DEPENDENCY_VALIDATION: '1',
  EXPO_PUBLIC_API_URL: apiUrl,
};

console.log(`Mobile API URL: ${apiUrl}`);

if (process.argv.includes('--offline')) {
  expoArgs.push('--offline');
}

if (process.argv.includes('--web')) {
  expoArgs.push('--web');
}

const api = start('API MySQL', process.execPath, [path.join(__dirname, 'index.js')]);
const web =
  process.platform === 'win32'
    ? start('Expo', 'cmd.exe', ['/d', '/c', expoBin, ...expoArgs], expoEnv)
    : start('Expo', expoBin, expoArgs, expoEnv);

function start(label, command, args, env = process.env) {
  const child = spawn(command, args, {
    cwd: rootDir,
    env,
    stdio: 'inherit',
    shell: false,
  });

  children.push(child);

  child.on('exit', (code, signal) => {
    if (signal) {
      stopAll();
      process.exit(0);
    }

    if (code !== 0) {
      console.error(`${label} stopped with exit code ${code}.`);
      stopAll(child);
      process.exit(code || 1);
    }
  });

  return child;
}

function stopAll(except) {
  for (const child of children) {
    if (child !== except && !child.killed) {
      child.kill();
    }
  }
}

process.on('SIGINT', () => {
  stopAll();
  process.exit(0);
});

process.on('SIGTERM', () => {
  stopAll();
  process.exit(0);
});

function getApiUrlForLan() {
  const configuredUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3001';

  try {
    const url = new URL(configuredUrl);

    if (!isLocalAddress(url.hostname)) {
      return configuredUrl.replace(/\/$/, '');
    }

    const lanAddress = findLanAddress();
    if (lanAddress) {
      url.hostname = lanAddress;
    }

    return url.toString().replace(/\/$/, '');
  } catch {
    return configuredUrl.replace(/\/$/, '');
  }
}

function findLanAddress() {
  const candidates = Object.entries(os.networkInterfaces())
    .filter(([name]) => !/(virtual|vethernet|vmware|hyper-v|loopback|docker|wsl)/i.test(name))
    .flatMap(([name, addresses]) =>
      (addresses || [])
        .filter((address) => address.family === 'IPv4' && !address.internal)
        .map((address) => ({ name, address: address.address })),
    )
    .filter(({ address }) => isPrivateIpv4(address));

  return (
    candidates.find(({ name }) => /(wi-?fi|wlan|wireless|ethernet)/i.test(name))?.address ||
    candidates.find(({ address }) => address.startsWith('192.168.'))?.address ||
    candidates[0]?.address
  );
}

function isLocalAddress(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || isPrivateIpv4(hostname);
}

function isPrivateIpv4(address) {
  const parts = address.split('.').map(Number);
  return (
    parts.length === 4 &&
    parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255) &&
    (parts[0] === 10 ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168))
  );
}
