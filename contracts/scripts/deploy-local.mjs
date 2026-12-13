import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ContractFactory, JsonRpcProvider, keccak256 } from 'ethers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifactPath =
  process.env.REGISTRY_ARTIFACT_PATH ??
  path.resolve(
    root,
    '../services/bff/contract_artifacts/WalletGuardRegistry.json',
  );
const artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'));
const provider = new JsonRpcProvider(
  process.env.LOCAL_EVM_RPC_URL ?? 'http://127.0.0.1:8545',
);
const network = await provider.getNetwork();
if (network.chainId !== 31337n)
  throw new Error(
    'Automatic deployment is restricted to the local development chain 31337. Public networks require a wallet signature.',
  );
const destination =
  process.env.REGISTRY_DEPLOYMENT_PATH ??
  path.resolve(root, '../contracts/deployments/31337.json');
if (fs.existsSync(destination)) {
  const previous = JSON.parse(fs.readFileSync(destination, 'utf8'));
  const receipt = await provider.getTransactionReceipt(
    previous.transaction_hash,
  );
  if (
    receipt?.status === 1 &&
    (await provider.getCode(previous.address)).toLowerCase() ===
      artifact.deployedBytecode.toLowerCase()
  ) {
    console.log(
      JSON.stringify(
        { ...previous, status: 'verified existing local deployment' },
        null,
        2,
      ),
    );
    process.exit(0);
  }
}
// The local node owns its unlocked development account; no signing material is loaded here.
const signer = await provider.getSigner(0);
const contract = await new ContractFactory(
  artifact.abi,
  artifact.bytecode,
  signer,
).deploy();
const receipt = await contract.deploymentTransaction().wait();
const address = await contract.getAddress();
const code = await provider.getCode(address);
if (
  receipt.status !== 1 ||
  code.toLowerCase() !== artifact.deployedBytecode.toLowerCase()
)
  throw new Error('Deployment verification failed');
const deployment = {
  contract_name: artifact.contractName,
  chain_id: 31337,
  network: 'Local development blockchain',
  address,
  transaction_hash: receipt.hash,
  block_number: receipt.blockNumber,
  runtime_code_hash: keccak256(code),
  compiler_version: artifact.compilerVersion,
  deployed_at: new Date().toISOString(),
};
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.writeFileSync(destination, JSON.stringify(deployment, null, 2) + '\n');
console.log(JSON.stringify(deployment, null, 2));
provider.destroy();
