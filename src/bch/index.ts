import axios, { AxiosInstance, AxiosResponse } from "axios"
import Address from "../address/index.js"
import OpReturnGenerator from "./op_returns.js"

import { 
  TransactionTemplateFixed, 
  walletTemplateP2pkhNonHd, 
  walletTemplateToCompilerBCH, 
  binToHex, 
  cashAddressToLockingBytecode as _cashAddressToLockingBytecode, 
  deriveHdPath, 
  deriveHdPrivateNodeFromSeed, 
  encodeTransaction, 
  generateTransaction, 
  hexToBin, 
  importWalletTemplate, 
  decodePrivateKeyWif, 
  secp256k1, 
  hash160, 
  encodeCashAddress, 
  CashAddressType, 
  CashAddressNetworkPrefix, 
  Output
} from "@bitauth/libauth";
import { mnemonicToSeedSync } from "bip39";

export interface BchUtxo {
  tx_hash: string;
  tx_pos: number;
  block?: number;
  value: bigint;
  wallet_index: string | null;
  address_path: string;
  txid?: string;
  vout?: number;
}

export interface CashtokenUtxo extends BchUtxo {
  amount: bigint
  decimals: number;
  tokenId: string,
  capability: 'none' | 'minting' | 'mutable',
  commitment: string,
  type: 'baton' | 'token',
}

export interface GetBchUtxosResponse {
  cumulativeValue: bigint;
  utxos: BchUtxo[];
}

export type BchUtxoOrder = 'asc' | 'desc'

export interface GetBchUtxosOptions {
  confirmed?: boolean,
  filterByMinValue?: boolean, // if true, filter out UTXOs that are below the given value
  maxInputs?: number, // positive integer cap on the number of UTXOs selected
  order?: BchUtxoOrder, // order UTXOs by value before selecting
}

export interface BchUtxoSelection {
  amount?: number, // target BCH amount in satoshis; send requests max(recipient total, amount)
  maxInputs?: number, // positive integer cap on selected UTXOs
  order?: BchUtxoOrder,
}

export interface GetCashtokensUtxosResponse {
  cumulativeValue: bigint;
  cumulativeTokenAmount: bigint;
  tokenDecimals: number;
  utxos: CashtokenUtxo[]
}

export interface GetCashtokensUtxosOptions {
  confirmed?: boolean,
  filterByMinValue?: boolean,
  maxInputs?: number, // positive integer cap on the number of UTXOs returned
  order?: BchUtxoOrder, // order UTXOs by token amount before selecting
}

// some fields are optional, we can reflect that later
export interface WatchTowerUtxoResponse {
  valid: boolean;
  address: string;
  wallet: string;
  minting_baton?: boolean;
  utxos: Array<{
    txid: string;
    amount: number; // token amount
    value: number; // denominated in satoshi
    vout: number;
    capability: 'none' | 'minting' | 'mutable' | null;
    commitment: string | null; // hex string; example f00d
    cashtoken_nft_details: Object | null;
    token_type: number | null; // slp token type; not relevant for cashtokens
    block: number;
    tokenid: string;
    token_name: string;
    decimals: number;
    token_ticker: string;
    is_cashtoken: boolean;
    wallet_index: null;
    address_path: string; // example '0/0'
  }>
}

export interface Token {
  tokenId: string;
  commitment?: string;
  capability?: string;
  amount?: bigint;
  txid?: string;
  vout?: number;
}

export interface Sender {
  walletHash?: string;
  mnemonic?: string;
  derivationPath?: string;
  address?: string;
  wif?: string;
}

export interface Recipient {
  address: string;
  amount?: number; // denominated in BCH
  tokenAmount?: bigint; // denominated in base units, not scaled by decimals
}

export interface SendRequest {
  sender: Sender;
  recipients: Array<Recipient>;
  feeFunder?: Sender;
  changeAddress?: string;
  utxos?: BchUtxo[] | CashtokenUtxo[];
  broadcast?: boolean;
  data?: string;
  token?: Token;
  minimizeInputs?: boolean; // default: true
  priceId?: number;
  utxoSelection?: BchUtxoSelection;
}

export interface SendResponse {
  success: boolean;
  transaction?: string;
  fee?: bigint;
  lackingSats?: bigint;
  error?: string;
}

const validateMaxInputs = (maxInputs?: number) => {
  if (maxInputs !== undefined && (!Number.isInteger(maxInputs) || maxInputs < 1)) {
    throw new Error('maxInputs must be a positive integer')
  }
}

const cashAddressToLockingBytecode = (address: string) => {
  const result = _cashAddressToLockingBytecode(address);
  if (typeof result === "string") {
    throw new Error(result);
  }

  return result;
}

const privateKeyToCashaddress = (privateKey: Uint8Array, isChipnet: boolean): string => {
  const publicKeyCompressed = secp256k1.derivePublicKeyCompressed(privateKey);
  if (typeof publicKeyCompressed === "string") {
    throw new Error(publicKeyCompressed);
  }
  const pubKeyHash = hash160(publicKeyCompressed);
  return encodeCashAddress({
    prefix: isChipnet ? CashAddressNetworkPrefix.testnet : CashAddressNetworkPrefix.mainnet,
    type: CashAddressType.p2pkh,
    payload: pubKeyHash
  }).address;
}

export default class BCH {
  isChipnet: boolean;
  _api: AxiosInstance;

  constructor(apiBaseUrl, isChipnet) {
    this.isChipnet = isChipnet
    this._api = axios.create({
      baseURL: apiBaseUrl,
      timeout: 60 * 1000  // 1 minute
    })
  }

  getDustLimit(tokenOutput = false) {
    if (tokenOutput) {
      return 1000;
    } else {
      return 546;
    }
  }

  // `value` is the target in satoshis for server-side selection (0 omits
  // `amount`) and the target used by the client-side filterByMinValue/
  // truncation loop when server selection is off.
  async getBchUtxos(handle: string, value: number, opts?: GetBchUtxosOptions): Promise<GetBchUtxosResponse> {
    let resp: AxiosResponse<WatchTowerUtxoResponse>;
    const params: Record<string, string | number | boolean | undefined> = {
      confirmed: opts?.confirmed,
    }

    // Opt-in server-side selection. Omitting maxInputs/order keeps the old
    // request shape (and old backend behavior) for existing callers.
    const serverSelection = !opts?.filterByMinValue && (
      opts?.maxInputs !== undefined || opts?.order !== undefined
    )
    if (serverSelection) {
      validateMaxInputs(opts?.maxInputs)
      if (value > 0) params.amount = Math.round(value)
      if (opts?.maxInputs !== undefined) params.max_inputs = opts.maxInputs
      if (opts?.order !== undefined) params.order = opts.order
    }

    if (handle.indexOf('wallet:') > -1) {
      resp = await this._api.get(`utxo/wallet/${handle.split('wallet:')[1]}/`, { params })
    } else {
      handle = new Address(handle).toCashAddress()
      resp = await this._api.get(`utxo/bch/${handle}/`, { params })
    }
    let cumulativeValue = 0n
    let inputBytes = 0
    let filteredUtxos = []
    const utxos = resp.data.utxos

    for (let i = 0; i < utxos.length; i++) {
      if (opts?.filterByMinValue) {
        if (utxos[i].value < this.getDustLimit()) {
          continue; // skip UTXOs below the dust limit
        }

        if (value > 0 && utxos[i].value < value) {
          continue; // skip UTXOs that are below the required value
        }
      }

      cumulativeValue = cumulativeValue + BigInt(utxos[i].value)
      filteredUtxos.push(utxos[i])

      // When the backend selected the UTXOs, keep its list as-is; re-running
      // the fee-aware break here would discard server-selected inputs (for
      // example small UTXOs ordered asc).
      if (!serverSelection && !opts?.filterByMinValue && value > 0) {
        inputBytes += 180  // average byte size of a single input
        const valuePlusFee = value + inputBytes
        if (cumulativeValue >= valuePlusFee) {
          break
        }
      }
    }
    return {
      cumulativeValue: cumulativeValue,
      utxos: filteredUtxos.map(function (item) {
        return {
          tx_hash: item.txid,
          tx_pos: item.vout,
          block: item.block,
          value: BigInt(item.value),
          wallet_index: item.wallet_index,
          address_path: item.address_path
        }
      })
    }
  }

  async getCashtokensUtxos(handle: string, token: Token, opts?: GetCashtokensUtxosOptions): Promise<GetCashtokensUtxosResponse> {
    let resp: AxiosResponse<WatchTowerUtxoResponse>
    const params: Record<string, string | number | boolean | undefined> = {
      is_cashtoken: true,
      confirmed: opts?.confirmed,
    }

    // Opt-in server-side selection scopes the query to this token category
    // and applies the target token amount, cap, and ordering in the backend.
    // Omitting maxInputs/order keeps the old request shape for existing callers.
    const serverSelection = !opts?.filterByMinValue && (
      opts?.maxInputs !== undefined || opts?.order !== undefined
    )
    if (serverSelection) {
      validateMaxInputs(opts?.maxInputs)
      // NFTs carry a capability ('none' is immutable, plus 'mutable' and
      // 'minting') and/or a commitment; fungible tokens carry neither.
      const isNft = token.commitment !== undefined || token.capability !== undefined
      if (isNft) params.is_cashtoken_nft = true
      const tokenAmount = token.amount !== undefined ? BigInt(token.amount) : undefined
      if (tokenAmount !== undefined && tokenAmount > 0n) params.amount = tokenAmount.toString()
      if (opts?.maxInputs !== undefined) params.max_inputs = opts.maxInputs
      if (opts?.order !== undefined) params.order = opts.order
    }

    const categoryPath = serverSelection ? `${token.tokenId}/` : ''
    if (handle.indexOf('wallet:') > -1) {
      resp = await this._api.get(`utxo/wallet/${handle.split('wallet:')[1]}/${categoryPath}`, { params })
    } else {
      resp = await this._api.get(`utxo/ct/${handle}/${categoryPath}`, { params })
    }

    let cumulativeValue = 0n
    let cumulativeTokenAmount = 0n
    let tokenDecimals = 0
    let filteredUtxos = []
    const utxos = resp.data.utxos.filter(val => val.commitment === (token.commitment === undefined ? null : token.commitment) && val.capability === (token.capability || null) && val.tokenid === token.tokenId);
    const requiredFtAmount = token.amount || 0n;
    if (utxos.length > 0) {
      tokenDecimals = utxos[0].decimals
    } else {
      return {
        cumulativeValue: 0n,
        cumulativeTokenAmount: 0n,
        tokenDecimals,
        utxos: []
      }
    }

    for (let i = 0; i < utxos.length; i++) {
      if (opts?.filterByMinValue) {
        if (requiredFtAmount > 0 && utxos[i].amount < requiredFtAmount) {
          continue; // skip UTXOs that are below the required value
        }
      }

      filteredUtxos.push(utxos[i])
      cumulativeTokenAmount = cumulativeTokenAmount + BigInt(utxos[i].amount)
      // Server-selected responses are already ordered, capped, and minimal.
      if (!serverSelection && !opts?.filterByMinValue && requiredFtAmount > 0n) {
        if (cumulativeTokenAmount > requiredFtAmount) {
          break
        }
      }
    }

    const finalUtxos = filteredUtxos.map(function (item) {
      cumulativeValue = cumulativeValue + BigInt(item.value)
      const finalizedUtxoFormat = {
        decimals: item.decimals,
        tokenId: item.tokenid,
        tx_hash: item.txid,
        tx_pos: item.vout,
        block: item.block,
        amount: BigInt(item.amount || 0),
        value: BigInt(item.value),
        wallet_index: item.wallet_index,
        address_path: item.address_path,
        capability: item.capability || undefined,
        commitment: item.commitment !== null ? item.commitment : undefined,
        txid: item.txid,
        vout: item.vout
      } as any

      return finalizedUtxoFormat
    })

    return {
      cumulativeValue: cumulativeValue,
      cumulativeTokenAmount: cumulativeTokenAmount,
      tokenDecimals: tokenDecimals,
      utxos: finalUtxos
    }
  }

  async broadcastTransaction(txHex: string, priceId?: number | null): Promise<{
    txid: string
    success: boolean
  } | {
    error: string
  }> {
    const payload: { transaction: string; price_id?: number } = { transaction: txHex }
    if (priceId !== undefined && priceId !== null) {
      payload.price_id = priceId
    }
    const resp = await this._api.post('broadcast/', payload)
    return resp as any
  }

  // Reworked to return private key instead of WIF
  retrievePrivateKey(mnemonic: string, derivationPath: string, addressPath: string): Uint8Array {
    const seedBuffer = mnemonicToSeedSync(mnemonic);
    const masterHDNode = deriveHdPrivateNodeFromSeed(seedBuffer);
    const child = deriveHdPath(masterHDNode, `${derivationPath}/${addressPath}`);
    if (typeof child === "string") {
      throw new Error(child);
    }

    return child.privateKey;
  }

  sanitizeUtxos({ utxos, value = 0n, isCashtoken, minimizeInputs = true, token }: { utxos: any[]; value?: bigint; minimizeInputs?: boolean; isCashtoken: boolean; token?: any }): GetBchUtxosResponse | GetCashtokensUtxosResponse {

    let cumulativeValue = 0n
    let cumulativeTokenAmount = 0n
    let tokenDecimals = 0
    let filteredUtxos: any[] = []

    if (isCashtoken) {
      // const token = token || {};
      utxos = utxos.filter(val => 
        (val.commitment ?? null) === (token?.commitment ?? null) && 
        (val.capability ?? null) === (token?.capability ?? null) && 
        val.tokenid === token?.tokenId);

      const requiredFtAmount = token?.amount || 0n;

      if (utxos.length > 0) {
        tokenDecimals = utxos[0].decimals
      } else {
        return {
          cumulativeValue: 0n,
          cumulativeTokenAmount: 0n,
          tokenDecimals,
          utxos: []
        }
      }

      for (let i = 0; i < utxos.length; i++) {
        filteredUtxos.push(utxos[i])
        cumulativeTokenAmount = cumulativeTokenAmount + BigInt(utxos[i].amount)
        if (minimizeInputs && requiredFtAmount > 0n &&
            cumulativeTokenAmount > requiredFtAmount) {
          break
        }
      }
    } else {
      let inputBytes = 0n
      for (let i = 0; i < utxos.length; i++) {
        cumulativeValue = cumulativeValue + BigInt(utxos[i].value)
        filteredUtxos.push(utxos[i])

        if (minimizeInputs && value > 0n) {
          inputBytes += 180n;  // average byte size of a single input
          const valuePlusFee = value + inputBytes;
          if (cumulativeValue >= valuePlusFee) {
            break
          }
        }
      }
    }

    const finalUtxos = filteredUtxos.map(function (item : any) {
      cumulativeValue = cumulativeValue + BigInt(item.value)
      let finalizedUtxoFormat = {
        tx_hash: item.tx_hash,
        tx_pos: item.tx_pos,
        block: item.block,
        value: BigInt(item.value),
        wallet_index: item.wallet_index,
        address_path: item.address_path
      } as any

      if (isCashtoken) {
        finalizedUtxoFormat = {
          ...finalizedUtxoFormat,
          amount: BigInt(item.amount || 0),
          decimals: item.decimals,
          tokenId: item.tokenId,
          capability: item.capability || undefined,
          commitment: item.commitment !== null ? item.commitment : undefined,
          txid: item.txid,
          vout: item.vout
        }
      }
      
      return finalizedUtxoFormat
    })

    return {
      cumulativeValue: cumulativeValue,
      cumulativeTokenAmount: cumulativeTokenAmount,
      tokenDecimals: tokenDecimals,
      utxos: finalUtxos
    }
  }

  async send({ sender, recipients, feeFunder, changeAddress, utxos, broadcast, data, token, minimizeInputs = true, priceId = null, utxoSelection }: SendRequest): Promise<SendResponse> {
    if (feeFunder && ((feeFunder.wif && feeFunder.wif === sender.wif) || (feeFunder.mnemonic && feeFunder.mnemonic === sender.mnemonic))) {
      return {
        success: false,
        error: "Using `feeFunder` same as `sender` is not supported"
      }
    }

    let walletHash: string;
    if (sender.walletHash !== undefined) {
      walletHash = sender.walletHash!
    }

    if (broadcast == undefined) {
      broadcast = true
    }

    let handle: string;
    if (walletHash) {
      handle = 'wallet:' + walletHash
    } else {
      handle = sender.address!
    }

    const template = importWalletTemplate(
      walletTemplateP2pkhNonHd
    );
    if (typeof template === "string") {
      return {
        success: false,
        error: `Transaction template error`
      }
    }

    const compiler = walletTemplateToCompilerBCH(template);

    const transaction: TransactionTemplateFixed<typeof compiler> = {
      inputs: [],
      locktime: 0,
      outputs: [],
      version: 2,
    }

    let satsFromCashtokens = 0n;
    let combinedUtxos: CashtokenUtxo[] = [];
    // we are sending cashtokens
    if (token?.tokenId) {
      let totalTokenSendAmount = 0n
      recipients.forEach(function (recipient: Recipient) {
        if (recipient.amount === undefined) {
          recipient.tokenAmount = BigInt(recipient.tokenAmount || 0);
        }
        totalTokenSendAmount = totalTokenSendAmount + BigInt(recipient.tokenAmount || 0)
      })

      if (totalTokenSendAmount === 0n && token.commitment === undefined) {
        return {
          success: false,
          error: 'can not send 0 fungible tokens'
        }
      }

      let cashtokensUtxos: GetCashtokensUtxosResponse | undefined;
      if (utxos && utxos.length > 0) {
        const sanitizedCashtokensUtxos = this.sanitizeUtxos({
          utxos,
          value: 0n,
          isCashtoken: true,
          minimizeInputs: minimizeInputs,
          token: { ...token, amount: BigInt(totalTokenSendAmount) }
        });
        cashtokensUtxos = sanitizedCashtokensUtxos as GetCashtokensUtxosResponse | undefined;
      }
      
      if (!cashtokensUtxos) {
        // NFTs are filtered client-side by capability/commitment and may
        // reference a specific outpoint, so keep their full category fetch.
        // (capability 'none' is an immutable NFT, not an FT marker).
        const isNft = token.commitment !== undefined || token.capability !== undefined
        const tokenSelectionOptions = utxoSelection && !isNft ? {
          maxInputs: utxoSelection.maxInputs,
          order: utxoSelection.order,
        } : undefined
        cashtokensUtxos = await this.getCashtokensUtxos(
          handle,
          { ...token, amount: BigInt(totalTokenSendAmount) },
          tokenSelectionOptions,
        )
      }

      // If NFT be more specific. Make sure to spend specific utxo.
      if (token.capability && token.txid !== undefined && token.vout !== undefined) {
        cashtokensUtxos.utxos = cashtokensUtxos.utxos.filter((val) => {
          return val.txid == token.txid && val.vout == token.vout
        })
      }

      if (!cashtokensUtxos.utxos?.length) {
        return {
          success: false,
          error: 'no suitable utxos were found to spend token'
        }
      }

      if (cashtokensUtxos.cumulativeTokenAmount < totalTokenSendAmount) {
        return {
          success: false,
          error: 'not enough fungible token amount available to send'
        }
      }

      // handle token change
      const diff = cashtokensUtxos.cumulativeTokenAmount - totalTokenSendAmount;
      if (diff > 0) {
        recipients.push({
          address: changeAddress,
          amount: 0, // will be set on the next step,
          tokenAmount: BigInt(diff)
        });
      }

      const tokenDustLimit = this.getDustLimit(true) / 1e8
      recipients.forEach(function (recipient) {
        if (recipient.tokenAmount) {
          const tokenUtxoBch = Number(cashtokensUtxos.utxos[0].value) / 1e8
          recipient.amount = Math.max(tokenUtxoBch, tokenDustLimit)
        }
      })

      combinedUtxos = cashtokensUtxos.utxos;
      satsFromCashtokens = cashtokensUtxos.utxos.reduce((subtotal, tokenUtxo) => subtotal + tokenUtxo.value, 0n)
    }

    let totalInput = 0n
    let totalOutput = 0n

    let totalSendAmount = 0n

    for (let i = 0; i < recipients.length; i++) {
      const recipient = recipients[i]
      const addressValidator = new Address(recipient.address)

      if (
        !addressValidator.isValidBCHAddress(this.isChipnet) &&
        !addressValidator.isP2SH() &&
        !addressValidator.isTokenAddress()
      ) {
        return {
          success: false,
          error: 'recipient should have a valid BCH address'
        }
      }
      const _amount = recipient.amount || (this.getDustLimit(recipient.tokenAmount !== undefined) / 1e8);
      totalSendAmount += BigInt(Math.round(_amount * 1e8))
    }

    const totalSendAmountSats = totalSendAmount

    let bchUtxos: GetBchUtxosResponse | undefined;
    if (!token?.tokenId && utxos && utxos?.length > 0) {
      const sanitizedBchUtxos = this.sanitizeUtxos({ 
        utxos, 
        isCashtoken: false, 
        minimizeInputs: true, 
        value: totalSendAmountSats 
      });
      bchUtxos = sanitizedBchUtxos as GetBchUtxosResponse | undefined;
    }
    
    if (!bchUtxos) {
      const selectionOptions = utxoSelection ? {
        maxInputs: utxoSelection.maxInputs,
        order: utxoSelection.order,
      } : undefined
      // `utxoSelection.amount` is a floor for the backend target: never ask
      // for less than the recipients need.
      const selectionAmount = utxoSelection?.amount !== undefined
        ? Math.max(Number(totalSendAmountSats), utxoSelection.amount)
        : Number(totalSendAmountSats)
      bchUtxos = await this.getBchUtxos(handle, selectionAmount, selectionOptions)
    }

    if (feeFunder === undefined) {
      const combinedSats = satsFromCashtokens + bchUtxos.cumulativeValue
      if (combinedSats < totalSendAmountSats) {
        let lackingSats = totalSendAmountSats - combinedSats
        const dust = BigInt(this.getDustLimit(true))

        if (lackingSats < dust) {
          lackingSats = dust
        }

        return {
          lackingSats,
          success: false,
          error: `not enough balance in sender (${combinedSats}) to cover the send amount (${totalSendAmountSats})`
        }
      }
    }

    combinedUtxos.push(...bchUtxos.utxos as any);

    for (let i = 0; i < combinedUtxos.length; i++) {
      totalInput = totalInput + combinedUtxos[i].value

      let inputPrivKey: Uint8Array;
      if (walletHash) {
        let addressPath: string;
        if (combinedUtxos[i].address_path) {
          addressPath = combinedUtxos[i].address_path
        } else {
          addressPath = combinedUtxos[i].wallet_index
        }

        inputPrivKey = this.retrievePrivateKey(
          sender.mnemonic,
          sender.derivationPath,
          addressPath
        )
      } else {
        const decodeResult = decodePrivateKeyWif(sender.wif);
        if (typeof decodeResult === "string") {
          return {
            success: false,
            error: decodeResult
          }
        }
        inputPrivKey = decodeResult.privateKey;
      }

      const libauthToken = combinedUtxos[i].tokenId ? {
        amount: BigInt(combinedUtxos[i].amount),
        category: hexToBin(combinedUtxos[i].tokenId),
        nft: combinedUtxos[i].commitment !== undefined ? {
          capability: combinedUtxos[i].capability,
          commitment: hexToBin(combinedUtxos[i].commitment)
        } : undefined
      } as Output["token"] : undefined

      transaction.inputs.push({
        outpointIndex: combinedUtxos[i].tx_pos,
        outpointTransactionHash: hexToBin(combinedUtxos[i].tx_hash),
        sequenceNumber: 0,
        unlockingBytecode: {
          compiler,
          data: {
            keys: { privateKeys: { key: inputPrivKey } },
          },
          valueSatoshis: combinedUtxos[i].value,
          script: "unlock",
          token: libauthToken,
        },
      });

      if (!changeAddress) {
        changeAddress = privateKeyToCashaddress(inputPrivKey, this.isChipnet);
      }
    }

    if (data) {
      const dataOpRetGen = new OpReturnGenerator()
      const dataOpReturn = dataOpRetGen.generateDataOpReturn(data)
      transaction.outputs.push({
        lockingBytecode: dataOpReturn,
        valueSatoshis: 0n,
        token: undefined
      });
    }

    for (let i = 0; i < recipients.length; i++) {
      const recipient = recipients[i]
      const _amount = recipient.amount || (this.getDustLimit(recipient.tokenAmount !== undefined) / 1e8);
      const sendAmount = BigInt(Math.round(_amount * 1e8))

      const libauthToken = recipients[i].tokenAmount !== undefined ? {
        amount: BigInt(recipients[i].tokenAmount),
        category: hexToBin(token.tokenId),
        nft: token.commitment !== undefined ? {
          capability: token.capability,
          commitment: hexToBin(token.commitment)
        } : undefined
      } as Output["token"] : undefined

      transaction.outputs.push({
        lockingBytecode: cashAddressToLockingBytecode(recipient.address).bytecode,
        valueSatoshis: sendAmount,
        token: libauthToken,
      });

      totalOutput = totalOutput + sendAmount
    }

    const estimatedTransaction = generateTransaction(transaction);

    if (!estimatedTransaction.success) {
      return {
        success: false,
        error: `${JSON.stringify((estimatedTransaction as any).errors, null, 2)}`
      }
    }
    const estimatedTransactionBin = encodeTransaction(estimatedTransaction.transaction);
    const byteCount = estimatedTransactionBin.length;

    const feeRate = 1.2 // 1.2 sats/byte fee rate

    let txFee = BigInt(Math.ceil(byteCount * feeRate))
    let senderRemainder = 0n

    if (feeFunder !== undefined) {
      let feeFunderUtxos: GetBchUtxosResponse;

      let feeFunderPrivKey: Uint8Array;
      if (feeFunder.derivationPath) {
        feeFunderUtxos = await this.getBchUtxos(`wallet:${feeFunder.walletHash}`, Number(txFee))
      } else {
        const decodeResult = decodePrivateKeyWif(feeFunder.wif);
        if (typeof decodeResult === "string") {
          return {
            success: false,
            error: decodeResult
          }
        }
        feeFunderPrivKey = decodeResult.privateKey;
        feeFunderUtxos = await this.getBchUtxos(feeFunder.address, Number(txFee))
      }

      if (feeFunderUtxos.cumulativeValue < txFee) {
        return {
          fee: txFee,
          success: false,
          error: `not enough balance in fee funder (${feeFunderUtxos.cumulativeValue}) to cover the fee (${txFee})`
        }
      }
      if (feeFunderUtxos.utxos.length > 2) {
        return {
          success: false,
          error: 'UTXOs of your fee funder are thinly spread out which can cause inaccurate fee computation'
        }
      }

      // Send BCH change back to sender address, if any
      senderRemainder = totalInput - totalOutput
      if (senderRemainder >= this.getDustLimit()) {
        transaction.outputs.push({
          lockingBytecode: cashAddressToLockingBytecode(changeAddress).bytecode,
          valueSatoshis: senderRemainder
        });
      } else {
        txFee += senderRemainder
      }

      let feeInputContrib = 0n
      for (let i = 0; i < feeFunderUtxos.utxos.length; i++) {
        totalInput = totalInput + feeFunderUtxos.utxos[i].value
        feeInputContrib = feeInputContrib + feeFunderUtxos.utxos[i].value
        txFee += BigInt(148); // This is the size of a typical BCH P2PKH input
        if (feeFunder.derivationPath) {
          let addressPath: string;
          if (feeFunderUtxos.utxos[i].address_path) {
              addressPath = feeFunderUtxos.utxos[i].address_path;
          }
          else {
              addressPath = feeFunderUtxos.utxos[i].wallet_index;
          }
          feeFunderPrivKey = this.retrievePrivateKey(feeFunder.mnemonic, feeFunder.derivationPath, addressPath)
          feeFunder.address = privateKeyToCashaddress(feeFunderPrivKey, this.isChipnet);
        }
        transaction.inputs.push({
          outpointIndex: feeFunderUtxos.utxos[i].tx_pos,
          outpointTransactionHash: hexToBin(feeFunderUtxos.utxos[i].tx_hash),
          sequenceNumber: 0,
          unlockingBytecode: {
            compiler,
            data: {
              keys: { privateKeys: { key: feeFunderPrivKey } },
            },
            valueSatoshis: feeFunderUtxos.utxos[i].value,
            script: "unlock",
            token: undefined,
          },
        });
      }

      const feeFunderRemainder = feeInputContrib - txFee
      if (feeFunderRemainder > this.getDustLimit()) {
        transaction.outputs.push({
          lockingBytecode: cashAddressToLockingBytecode(feeFunder.address).bytecode,
          valueSatoshis: feeFunderRemainder,
          token: undefined
        })
      } else {
        txFee += feeFunderRemainder
      }
    } else {
      // Send the BCH change back to the wallet, if any
      senderRemainder = totalInput - (totalOutput + txFee)
      if (senderRemainder >= this.getDustLimit()) {
        transaction.outputs.push({
          lockingBytecode: cashAddressToLockingBytecode(changeAddress).bytecode,
          valueSatoshis: senderRemainder,
          token: undefined, // no tokens in bch change
        })
      } else {
        const senderRemainderNum = senderRemainder
        if (senderRemainderNum < 0n) {
          return {
            fee: txFee,
            success: false,
            error: `not enough balance in sender (${senderRemainder}) to cover the fee (${txFee})`
          }
        } else {
          txFee += senderRemainderNum
        }
      }
    }

    const result = generateTransaction(transaction);

    if (!result.success) {
      return {
        success: false,
        error: `${JSON.stringify((result as any).errors, null, 2)}`
      }
    }
    const hex = binToHex(encodeTransaction(result.transaction));

    if (broadcast) {
      try {
        const response = await this.broadcastTransaction(hex, priceId)
        return (response as any).data
      } catch (error) {
        return error.response.data
      }
    } else {
      return {
        success: true,
        transaction: hex,
        fee: txFee
      }
    }
  }
}
