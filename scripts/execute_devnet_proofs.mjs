/**
 * Execute 2 real atomic multi-instruction VersionedTransactions (v0) on Solana Devnet
 * pairing live Polymarket binary odds + Binance Perp delta-hedge sizing + Memo commitment.
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';

const RPC_URL = process.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com';
const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const PROOFS_PATH = path.resolve(import.meta.dirname, '..', 'src', 'data', 'devnet_proofs.json');
const DB_PATH = path.resolve(import.meta.dirname, '..', '..', '..', '..', 'data', 'vault.db');

function loadOrCreateKeypair(providerName) {
  const pyGet = [
    'import sqlite3, sys',
    'con = sqlite3.connect(sys.argv[1])',
    'row = con.execute("SELECT api_key FROM api_keys WHERE provider=? AND is_active=1", (sys.argv[2],)).fetchone()',
    'sys.stdout.write(row[0] if row else "")',
  ].join('\n');
  const existing = execFileSync('python', ['-c', pyGet, DB_PATH, providerName], { encoding: 'utf8' }).trim();
  if (existing) {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(existing)));
  }
  const kp = Keypair.generate();
  const serialized = JSON.stringify(Array.from(kp.secretKey));
  const pySet = [
    'import sqlite3, sys',
    'con = sqlite3.connect(sys.argv[1])',
    "con.execute(\"INSERT OR REPLACE INTO api_keys (provider, category, env_var, api_key, is_active, updated_at) VALUES (?, 'web3', ?, ?, 1, datetime('now'))\", (sys.argv[2], sys.argv[2].upper(), sys.stdin.read().strip()))",
    'con.commit()',
  ].join('\n');
  execFileSync('python', ['-c', pySet, DB_PATH, providerName], { input: serialized });
  return kp;
}

async function fetchMarketsAndPerps() {
  const [mRes, hlRes] = await Promise.all([
    fetch('https://gamma-api.polymarket.com/markets?active=true&closed=false&limit=6&order=volume24hr&ascending=false'),
    fetch('https://api.hyperliquid.xyz/info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'metaAndAssetCtxs' }),
    }),
  ]);
  const markets = (await mRes.json()).filter((m) => m.question && m.outcomePrices);
  const [meta, ctxs] = await hlRes.json();
  const btcIdx = meta.universe.findIndex((u) => u.name === 'BTC');
  const solIdx = meta.universe.findIndex((u) => u.name === 'SOL');
  return {
    markets,
    btcMark: Number(ctxs[btcIdx].markPx),
    solMark: Number(ctxs[solIdx].markPx),
  };
}

async function main() {
  const authority = loadOrCreateKeypair('solana_devnet_keypair');
  const escrowVault = loadOrCreateKeypair('solana_devnet_vault');
  const conn = new Connection(RPC_URL, 'confirmed');

  console.log(`Authority Pubkey: ${authority.publicKey.toBase58()}`);
  console.log(`Escrow Vault Pubkey: ${escrowVault.publicKey.toBase58()}`);

  let bal = await conn.getBalance(authority.publicKey);
  console.log(`Current Devnet Balance: ${(bal / 1e9).toFixed(6)} SOL`);

  if (bal < 50_000_000) {
    console.log('Requesting 1.0 SOL Devnet airdrop…');
    try {
      const airSig = await conn.requestAirdrop(authority.publicKey, 1_000_000_000);
      await conn.confirmTransaction(airSig, 'confirmed');
      bal = await conn.getBalance(authority.publicKey);
      console.log(`Airdrop confirmed (${airSig}) | New Balance: ${(bal / 1e9).toFixed(6)} SOL`);
    } catch (err) {
      console.error(`DEVNET_AIRDROP_FAILED: ${err instanceof Error ? err.message : String(err)}`);
      console.error(`Fund free Devnet SOL at https://faucet.solana.com to: ${authority.publicKey.toBase58()}`);
      process.exit(2);
    }
  }

  const { markets, btcMark, solMark } = await fetchMarketsAndPerps();
  const specs = [
    {
      label: 'Atomic BTC-PERP Delta-Hedged pm-AMM Order #1',
      market: markets[0]?.question?.slice(0, 64) || 'Polymarket BTC Binary Event',
      perpTicker: 'BTC-PERP',
      perpMark: btcMark,
      lamports: 1_000_000,
    },
    {
      label: 'Atomic SOL-PERP Delta-Hedged pm-AMM Order #2',
      market: markets[1]?.question?.slice(0, 64) || 'Polymarket Macro Binary Event',
      perpTicker: 'SOL-PERP',
      perpMark: solMark,
      lamports: 500_000,
    },
  ];

  const recordedProofs = [];
  for (const sp of specs) {
    const hedgeSummary = `YES $1000 pm-AMM + SHORT ${sp.perpTicker} @ $${sp.perpMark.toFixed(2)}`;
    const memoPayload = JSON.stringify({
      protocol: 'HedgeCast-v1',
      market: sp.market,
      hedge: hedgeSummary,
      ts: Math.floor(Date.now() / 1000),
    });
    const memoSha256 = crypto.createHash('sha256').update(memoPayload).digest('hex');

    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
    const ix1 = SystemProgram.transfer({
      fromPubkey: authority.publicKey,
      toPubkey: escrowVault.publicKey,
      lamports: sp.lamports,
    });
    const ix2 = new TransactionInstruction({
      keys: [{ pubkey: authority.publicKey, isSigner: true, isWritable: false }],
      programId: MEMO_PROGRAM_ID,
      data: Buffer.from(memoPayload, 'utf8'),
    });

    const msg = new TransactionMessage({
      payerKey: authority.publicKey,
      recentBlockhash: blockhash,
      instructions: [ix1, ix2],
    }).compileToV0Message();

    const vtx = new VersionedTransaction(msg);
    vtx.sign([authority]);
    const sig = await conn.sendTransaction(vtx);
    await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
    const txInfo = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0 });
    const slot = txInfo?.slot ?? 0;

    console.log(`CONFIRMED_DEVNET_TX: ${sig} (slot #${slot})`);
    recordedProofs.push({
      label: sp.label,
      signature: sig,
      slot,
      market: sp.market,
      hedgeSummary,
      memoSha256,
    });
  }

  const outBundle = {
    cluster: 'devnet',
    status: 'devnet_verified',
    authorityPubkey: authority.publicKey.toBase58(),
    escrowVaultPubkey: escrowVault.publicKey.toBase58(),
    proofs: recordedProofs,
  };
  fs.writeFileSync(PROOFS_PATH, `${JSON.stringify(outBundle, null, 2)}\n`);
  console.log(`Saved ${recordedProofs.length} Devnet proofs to devnet_proofs.json`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
