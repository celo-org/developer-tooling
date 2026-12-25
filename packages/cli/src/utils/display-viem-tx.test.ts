import { PublicCeloClient } from '@celo/actions'
import { ux } from '@oclif/core'
import {
  ContractFunctionExecutionError,
  createWalletClient,
  custom,
  EstimateGasExecutionError,
  ExecutionRevertedError,
  parseAbi,
  RpcRequestError,
  TransactionExecutionError,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { celo } from 'viem/chains'
import { displayViemTx } from './cli'

function estimationFailure(message: string, data?: string) {
  const rpcError = new RpcRequestError({
    body: { method: 'eth_estimateGas' },
    error: { code: 3, message, data },
    url: 'http://localhost:8545',
  })
  const revertedError = new ExecutionRevertedError({ cause: rpcError, message })
  const estimationError = new EstimateGasExecutionError(revertedError, {})
  const transactionError = new TransactionExecutionError(estimationError, { account: null })

  return new ContractFunctionExecutionError(transactionError, {
    abi: parseAbi(['function confirmTransaction(uint256 transactionId)']),
    args: [0n],
    functionName: 'confirmTransaction',
    contractAddress: '0x0000000000000000000000000000000000000001',
  })
}

describe('displayViemTx', () => {
  const waitForTransactionReceipt = jest.fn()
  const client = { waitForTransactionReceipt } as unknown as PublicCeloClient
  let stop: jest.SpyInstance

  beforeEach(() => {
    jest.spyOn(ux.action, 'start').mockImplementation(() => undefined)
    stop = jest.spyOn(ux.action, 'stop').mockImplementation(() => undefined)
    jest.spyOn(console, 'log').mockImplementation(() => undefined)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it.each(['0', '21000'])(
    'explains an RPC gas allowance of %s while preserving the original error',
    async (allowance) => {
      const original = estimationFailure(`gas required exceeds allowance (${allowance})`)

      await expect(
        displayViemTx('multisig: approving transaction', Promise.reject(original), client)
      ).rejects.toMatchObject({
        cause: original,
        shortMessage: expect.stringContaining('Check that the sender has enough CELO'),
      })
      expect(stop).toHaveBeenCalledWith(
        expect.stringContaining('failed: Gas estimation exceeded the available allowance.')
      )
      expect(waitForTransactionReceipt).not.toHaveBeenCalled()
    }
  )

  it('handles a gas estimate rejected by the RPC before signing or sending', async () => {
    const request = jest.fn(async ({ method }: { method: string }) => {
      if (method !== 'eth_estimateGas') {
        throw new Error(`Unexpected RPC method: ${method}`)
      }
      throw new RpcRequestError({
        body: { method },
        error: { code: -32000, message: 'gas required exceeds allowance (0)' },
        url: 'http://localhost:8545',
      })
    })
    const wallet = createWalletClient({
      account: privateKeyToAccount(
        '0x0000000000000000000000000000000000000000000000000000000000000001'
      ),
      chain: celo,
      transport: custom({ request }, { retryCount: 0 }),
    })

    await expect(
      displayViemTx(
        'multisig: approving transaction',
        wallet.writeContract({
          abi: parseAbi(['function confirmTransaction(uint256 transactionId)']),
          address: '0x0000000000000000000000000000000000000001',
          functionName: 'confirmTransaction',
          args: [0n],
          nonce: 0,
          maxFeePerGas: 1n,
          maxPriorityFeePerGas: 1n,
        }),
        client
      )
    ).rejects.toMatchObject({
      shortMessage: expect.stringContaining('Check that the sender has enough CELO'),
    })
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ method: 'eth_estimateGas' }))
    expect(waitForTransactionReceipt).not.toHaveBeenCalled()
  })

  it.each<[string, string, string | undefined]>([
    ['an ordinary revert', 'execution reverted: Not an owner', undefined],
    [
      'a matching contract revert reason',
      'execution reverted: gas required exceeds allowance (0)',
      undefined,
    ],
    ['a revert with matching text and data', 'gas required exceeds allowance (0)', '0x1234'],
  ])('preserves %s', async (_description, message, data) => {
    const original = estimationFailure(message, data)
    await expect(displayViemTx('approve', Promise.reject(original), client)).rejects.toBe(original)
    expect(stop).toHaveBeenCalledWith(`failed: ${original.message}`)
    expect(waitForTransactionReceipt).not.toHaveBeenCalled()
  })

  it('preserves matching text outside gas estimation', async () => {
    const original = new Error('gas required exceeds allowance (0)')
    await expect(displayViemTx('approve', Promise.reject(original), client)).rejects.toBe(original)
    expect(stop).toHaveBeenCalledWith(`failed: ${original.message}`)
  })
})
