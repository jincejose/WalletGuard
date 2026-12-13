import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import fs from 'node:fs';
import { ContractFactory, JsonRpcProvider, ZeroAddress } from 'ethers';

const artifact = JSON.parse(
  fs.readFileSync(
    new URL(
      '../../services/bff/contract_artifacts/WalletGuardRegistry.json',
      import.meta.url,
    ),
    'utf8',
  ),
);
const provider = new JsonRpcProvider(
  process.env.LOCAL_EVM_RPC_URL ?? 'http://127.0.0.1:8545',
);
let registry, owner, other, spender;
before(async () => {
  assert.equal(
    (await provider.getNetwork()).chainId,
    31337n,
    'Contract tests must use the local chain',
  );
  owner = await provider.getSigner(0);
  other = await provider.getSigner(1);
  spender = await (await provider.getSigner(2)).getAddress();
  registry = await new ContractFactory(
    artifact.abi,
    artifact.bytecode,
    owner,
  ).deploy();
  await registry.waitForDeployment();
});
test('deployed runtime matches the compiled source artifact', async () => {
  assert.equal(
    (await provider.getCode(await registry.getAddress())).toLowerCase(),
    artifact.deployedBytecode.toLowerCase(),
  );
});
test('a wallet can block/unblock a spender and events identify that wallet', async () => {
  const receipt = await (
    await registry.setSpenderBlocked(spender, true)
  ).wait();
  assert.equal(
    await registry.isSpenderBlocked(await owner.getAddress(), spender),
    true,
  );
  const event = receipt.logs
    .map((log) => registry.interface.parseLog(log))
    .find((log) => log?.name === 'SpenderBlockUpdated');
  assert.equal(event.args.owner, await owner.getAddress());
  assert.equal(event.args.spender, spender);
  assert.equal(event.args.isBlocked, true);
  await (await registry.setSpenderBlocked(spender, false)).wait();
  assert.equal(
    await registry.isSpenderBlocked(await owner.getAddress(), spender),
    false,
  );
});
test('another caller cannot overwrite the first wallet preference', async () => {
  await (await registry.setSpenderBlocked(spender, true)).wait();
  await (
    await registry.connect(other).setSpenderBlocked(spender, false)
  ).wait();
  assert.equal(
    await registry.isSpenderBlocked(await owner.getAddress(), spender),
    true,
  );
  assert.equal(
    await registry.isSpenderBlocked(await other.getAddress(), spender),
    false,
  );
});
test('zero spender is rejected and the contract cannot accept ETH', async () => {
  await assert.rejects(registry.setSpenderBlocked(ZeroAddress, true));
  await assert.rejects(
    owner.sendTransaction({ to: await registry.getAddress(), value: 1n }),
  );
  await assert.rejects(
    registry.setSpenderBlocked(spender, true, { value: 1n }),
  );
});
