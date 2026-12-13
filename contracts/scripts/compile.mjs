import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import solc from 'solc';
import { Interface, keccak256, toUtf8Bytes } from 'ethers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(
  path.join(root, 'src/WalletGuardRegistry.sol'),
  'utf8',
);
const input = {
  language: 'Solidity',
  sources: { 'WalletGuardRegistry.sol': { content: source } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: 'paris',
    outputSelection: {
      '*': {
        '*': [
          'abi',
          'evm.bytecode.object',
          'evm.deployedBytecode.object',
          'metadata',
        ],
      },
    },
  },
};
const output = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = (output.errors ?? []).filter(
  (error) => error.severity === 'error',
);
if (errors.length)
  throw new Error(errors.map((error) => error.formattedMessage).join('\n'));
const compiled =
  output.contracts['WalletGuardRegistry.sol'].WalletGuardRegistry;
const abi = new Interface(compiled.abi);
const artifact = {
  contractName: 'WalletGuardRegistry',
  compilerVersion: solc.version(),
  sourceHash: keccak256(toUtf8Bytes(source)),
  abi: compiled.abi,
  bytecode: `0x${compiled.evm.bytecode.object}`,
  deployedBytecode: `0x${compiled.evm.deployedBytecode.object}`,
  selectors: Object.fromEntries(
    ['setSpenderBlocked', 'isSpenderBlocked'].map((name) => [
      name,
      abi.getFunction(name).selector,
    ]),
  ),
};
const destination =
  process.env.REGISTRY_ARTIFACT_PATH ??
  path.resolve(
    root,
    '../services/bff/contract_artifacts/WalletGuardRegistry.json',
  );
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.writeFileSync(destination, JSON.stringify(artifact, null, 2) + '\n');
console.log(
  `Compiled ${artifact.contractName} with ${artifact.compilerVersion}`,
);
