import { jest } from "@jest/globals";
import type { AxiosResponse } from "axios";
import { decodeTransaction as _decodeTransaction, binToHex, hexToBin, lockingBytecodeToCashAddress } from "@bitauth/libauth";
import BCH, { SendRequest } from "../bch";
import { setupAxiosMock } from "../test/axios";
import Wallet from "../wallet";

const decodeTransaction = (txHex: string) => {
  const transaction = _decodeTransaction(hexToBin(txHex));
  if (typeof transaction === "string") {
    throw transaction;
  }

  // Helper to parse OP_RETURN data pushes from locking bytecode
  const parseOpReturnData = (bytecode: Uint8Array): string[] | undefined => {
    if (bytecode[0] !== 0x6a) return undefined;
    const data: string[] = [];
    let offset = 1; // Skip OP_RETURN opcode
    while (offset < bytecode.length) {
      const opcode = bytecode[offset];
      if (opcode === 0x6a) break; // Another OP_RETURN, shouldn't happen
      if (opcode < 0x4c) {
        // Direct push of 0-75 bytes
        const length = opcode;
        if (offset + 1 + length <= bytecode.length) {
          data.push(new TextDecoder().decode(bytecode.slice(offset + 1, offset + 1 + length)));
          offset += 1 + length;
        } else {
          break;
        }
      } else if (opcode === 0x4c) {
        // PUSHDATA1
        const length = bytecode[offset + 1];
        if (offset + 2 + length <= bytecode.length) {
          data.push(new TextDecoder().decode(bytecode.slice(offset + 2, offset + 2 + length)));
          offset += 2 + length;
        } else {
          break;
        }
      } else {
        // For other opcodes, just stop parsing
        break;
      }
    }
    return data;
  };

  return {
    locktime: transaction.locktime,
    version: transaction.version,
    inputs: transaction.inputs.map(val => ({
      txid: binToHex(val.outpointTransactionHash),
      vout: val.outpointIndex,
      sequenceNumber: val.sequenceNumber,
      unlockingBytecode: val.unlockingBytecode
      })),
    outputs: transaction.outputs.map(val => ({
      data: parseOpReturnData(val.lockingBytecode),
      address: val.lockingBytecode[0] === 0x6a ? undefined : lockingBytecodeToCashAddress({ bytecode: val.lockingBytecode, prefix: "bchtest" }) as string,
      satoshis: Number(val.valueSatoshis),
      token: val.token ? {
        amount: val.token.amount,
        tokenId: binToHex(val.token.category),
        commitment: val.token?.nft?.commitment ? binToHex(val.token?.nft?.commitment) : undefined,
        capability: val.token?.nft?.capability
      } : undefined
    }))};
}

const sendRequest = {
  sender: {
      walletHash: "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32",
      mnemonic: "excuse mother slide subject desert ability dad slab observe mandate tiger code",
      derivationPath: "m/44'/145'/0'"
  },
  recipients: [
      {
          address: "bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv",
          amount: 0.09994649
      }
  ],
  changeAddress: "bchtest:qqeytp52dh9wxwm7rue92nfm6hqxmpwj5qv6qqfhp8",
  broadcast: false,
  data: undefined,
  feeFunder: undefined
}

const utxosResponse = {
  valid: true,
  wallet: 'f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32',
  utxos: [
    {
      txid: '87ef6aa53c25638103daecb7e0ab347c921033f8b8e60941431e911d9ab7dae2',
      value: 9967874,
      vout: 1,
      block: null,
      wallet_index: null,
      address_path: '0/0'
    },
    {
      txid: '87ef6aa53c25638103daecb7e0ab347c921033f8b8e60941431e911d9ab7dae2',
      value: 10000,
      vout: 0,
      block: null,
      wallet_index: null,
      address_path: '0/0'
    },
    {
      txid: 'c34d9f77e8184b10c731701b9aedfb5242fc08af8b43669e30836ec5412d2518',
      value: 17350,
      vout: 1,
      block: 148865,
      wallet_index: null,
      address_path: '0/0'
    }
  ]
}

const feeFunderUtxosResponse = {
  valid: true,
  wallet: 'b955983e994603dd8a73b2869450e32f77bb0c8b2063ba5cd61e8186c51705ba',
  utxos: [
    {
      txid: '7c921033f8b8e60941431e911d9ab7dae287ef6aa53c25638103daecb7e0ab34',
      value: 400000,
      vout: 1,
      block: null,
      wallet_index: null,
      address_path: '0/0'
    },
  ]
}

const feeFunderTooManyUtxosResponse = {
  valid: true,
  wallet: 'b955983e994603dd8a73b2869450e32f77bb0c8b2063ba5cd61e8186c51705ba',
  utxos: [
    {
      txid: '7c921033f8b8e60941431e911d9ab7dae287ef6aa53c25638103daecb7e0ab34',
      value: 100,
      vout: 1,
      block: null,
      wallet_index: null,
      address_path: '0/0'
    },
    {
      txid: '7c921033f8b8e60941431e911d9ab7dae287ef6aa53c25638103daecb7e0ab34',
      value: 100,
      vout: 1,
      block: null,
      wallet_index: null,
      address_path: '0/0'
    },
    {
      txid: '7c921033f8b8e60941431e911d9ab7dae287ef6aa53c25638103daecb7e0ab34',
      value: 400000,
      vout: 1,
      block: null,
      wallet_index: null,
      address_path: '0/0'
    },
  ]
}

const feeFunderNoUtxosResponse = {
  valid: true,
  wallet: 'b955983e994603dd8a73b2869450e32f77bb0c8b2063ba5cd61e8186c51705ba',
  utxos: []
}

const tokenSendRequest = {
  sender: {
      walletHash: "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32",
      mnemonic: "excuse mother slide subject desert ability dad slab observe mandate tiger code",
      derivationPath: "m/44'/145'/0'"
  },
  recipients: [
      {
          address: "bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv",
          tokenAmount: 5n
      }
  ],
  changeAddress: "bchtest:qqeytp52dh9wxwm7rue92nfm6hqxmpwj5qv6qqfhp8",
  broadcast: false,
  data: undefined,
  feeFunder: undefined,
  token: { tokenId: "9bd5b8f1ca10e4034ddd88d3541474a22c78f6d0ae3e2d54d3dfdbc62b34ac8d" }
}

const tokenNFTSendRequest = {
  sender: {
      walletHash: "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32",
      mnemonic: "excuse mother slide subject desert ability dad slab observe mandate tiger code",
      derivationPath: "m/44'/145'/0'"
  },
  recipients: [
      {
          address: "bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv",
          // tokenAmount: 0n
      }
  ],
  changeAddress: "bchtest:qqeytp52dh9wxwm7rue92nfm6hqxmpwj5qv6qqfhp8",
  broadcast: false,
  data: undefined,
  feeFunder: undefined,
  token: {
    tokenId: "17403493f012fd0916f3cb0c14aa385fccfda7415c4d201b2db2b12428e1ecc7",
    capability: "minting",
    commitment: ""
  }
} as SendRequest

const tokensResponse = {
  valid: true,
  wallet: 'f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32',
  utxos: [
    {
      txid: '3bf095bc551a3bd18ded26f6187cec028eaf207f114df000eff30617e24fb87e',
      amount: 0,
      value: 1000,
      vout: 1,
      capability: 'none',
      commitment: 'beef',
      cashtoken_nft_details: {},
      token_type: null,
      block: 148865,
      tokenid: "17403493f012fd0916f3cb0c14aa385fccfda7415c4d201b2db2b12428e1ecc7",
      token_name: null,
      decimals: null,
      token_ticker: null,
      is_cashtoken: true,
      wallet_index: null,
      address_path: '0/0'
    },
    {
      txid: '3bf095bc551a3bd18ded26f6187cec028eaf207f114df000eff30617e24fb87e',
      amount: 0,
      value: 1000,
      vout: 0,
      capability: 'minting',
      commitment: '',
      cashtoken_nft_details: {},
      token_type: null,
      block: 148865,
      tokenid: "17403493f012fd0916f3cb0c14aa385fccfda7415c4d201b2db2b12428e1ecc7",
      token_name: null,
      decimals: null,
      token_ticker: null,
      is_cashtoken: true,
      wallet_index: null,
      address_path: '0/0'
    },
    {
      txid: 'd45596de09fe1fff61d43c3cc4d8b5d5c1f89a03b37367e534e586b4e7f4d7f1',
      amount: 10,
      value: 1000,
      vout: 0,
      capability: null,
      commitment: null,
      cashtoken_nft_details: null,
      token_type: null,
      block: 148842,
      tokenid: '9bd5b8f1ca10e4034ddd88d3541474a22c78f6d0ae3e2d54d3dfdbc62b34ac8d',
      token_name: '',
      decimals: 0,
      token_ticker: '',
      is_cashtoken: true,
      wallet_index: null,
      address_path: '0/0'
    }
  ]
}

const emptyTokensResponse = {
  valid: true,
  wallet: 'f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32',
  utxos: []
}


describe('plain bch', () => {
  test('test sending bch', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    const result = await bch.send(sendRequest);
    const transaction = decodeTransaction(result.transaction!);
    expect(transaction.inputs.length).toBe(3);
    expect(transaction.outputs.length).toBe(1);
  })

  test('getBchUtxos keeps the old request when selection options are omitted', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    const getSpy = jest.spyOn(bch._api, 'get').mockResolvedValue({ data: utxosResponse } as any);

    await bch.getBchUtxos(`wallet:${walletHash}`, 12000);

    expect(getSpy).toHaveBeenCalledWith(`utxo/wallet/${walletHash}/`, {
      params: { confirmed: undefined }
    });
  })

  test('getBchUtxos sends amount, max_inputs, and order when selection is enabled', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    const getSpy = jest.spyOn(bch._api, 'get').mockResolvedValue({ data: utxosResponse } as any);

    await bch.getBchUtxos(`wallet:${walletHash}`, 12000, { maxInputs: 10, order: 'desc' });

    expect(getSpy).toHaveBeenCalledWith(`utxo/wallet/${walletHash}/`, {
      params: { confirmed: undefined, amount: 12000, max_inputs: 10, order: 'desc' }
    });
  })

  test('getBchUtxos does not enable server selection in filterByMinValue mode', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    const getSpy = jest.spyOn(bch._api, 'get').mockResolvedValue({ data: utxosResponse } as any);

    await bch.getBchUtxos(`wallet:${walletHash}`, 12000, {
      filterByMinValue: true, maxInputs: 10, order: 'desc'
    });

    expect(getSpy).toHaveBeenCalledWith(`utxo/wallet/${walletHash}/`, {
      params: { confirmed: undefined }
    });
  })

  test('send forwards utxoSelection to the BCH UTXO endpoint', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    const getSpy = jest.spyOn(bch._api, 'get').mockResolvedValue({
      data: { valid: true, wallet: walletHash, utxos: [utxosResponse.utxos[0]] }
    } as unknown as AxiosResponse);

    const result = await bch.send({
      ...sendRequest,
      recipients: [{ address: "bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv", amount: 0.00012 }],
      utxoSelection: { amount: 12000, maxInputs: 10, order: 'desc' }
    });

    expect(result.success).toBe(true);
    expect(getSpy).toHaveBeenCalledWith(`utxo/wallet/${walletHash}/`, {
      params: { confirmed: undefined, amount: 12000, max_inputs: 10, order: 'desc' }
    });
    const transaction = decodeTransaction(result.transaction!);
    expect(transaction.inputs.length).toBe(1);
  })

  test('getBchUtxos omits amount when value is 0 with selection options', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    const getSpy = jest.spyOn(bch._api, 'get').mockResolvedValue(
      { data: utxosResponse } as unknown as AxiosResponse,
    );

    await bch.getBchUtxos(`wallet:${walletHash}`, 0, { maxInputs: 2, order: 'asc' });

    expect(getSpy).toHaveBeenCalledWith(`utxo/wallet/${walletHash}/`, {
      params: { confirmed: undefined, max_inputs: 2, order: 'asc' }
    });
  })

  test('getBchUtxos keeps the full server-selected list without re-truncating', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    jest.spyOn(bch._api, 'get').mockResolvedValue(
      { data: utxosResponse } as unknown as AxiosResponse,
    );

    // The first UTXO alone exceeds 12000, so the old client-side break would
    // have discarded the server-selected inputs ordered asc.
    const result = await bch.getBchUtxos(`wallet:${walletHash}`, 12000, { maxInputs: 3, order: 'asc' });

    expect(result.utxos.length).toBe(3);
    expect(result.cumulativeValue).toBe(9967874n + 10000n + 17350n);
  })

  test('getBchUtxos rejects non-positive maxInputs before requesting', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    const getSpy = jest.spyOn(bch._api, 'get');

    await expect(
      bch.getBchUtxos(`wallet:${walletHash}`, 12000, { maxInputs: 0 })
    ).rejects.toThrow('maxInputs must be a positive integer');
    expect(getSpy).not.toHaveBeenCalled();
  })

  test('send forwards asc order and derives the target from recipients when amount is omitted', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    setupAxiosMock(
      `utxo/wallet/${walletHash}/?amount=12000&max_inputs=2&order=asc`,
      { valid: true, wallet: walletHash, utxos: [utxosResponse.utxos[1], utxosResponse.utxos[2]] },
      bch._api,
    );

    const result = await bch.send({
      ...sendRequest,
      recipients: [{ address: "bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv", amount: 0.00012 }],
      utxoSelection: { maxInputs: 2, order: 'asc' }
    });

    expect(result.success).toBe(true);
    const transaction = decodeTransaction(result.transaction!);
    expect(transaction.inputs.length).toBe(2);
  })

  test('test wif sender', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const handle = "bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv";

    setupAxiosMock(`utxo/bch/${handle}/`, utxosResponse, bch._api);
    const result = await bch.send({...sendRequest, sender: {
      address: "bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv",
      wif: "cPVDKBRg4qgpqUd86KvPU4gyA3YjCYGmuyMrcsSN479WUFS6dy29"
    }});
    const transaction = decodeTransaction(result.transaction!);
    expect(transaction.inputs.length).toBe(3);
    expect(transaction.outputs.length).toBe(1);
  })

  test('test change address not set', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    const result = await bch.send({...sendRequest, changeAddress: undefined });
    const transaction = decodeTransaction(result.transaction!);
    expect(transaction.inputs.length).toBe(3);
    expect(transaction.outputs.length).toBe(1);
  })

  test('test sending bch with change', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    const result = await bch.send({...sendRequest, recipients: [
      {
        address: "bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv",
        amount: 18000 / 1e8
      }
    ]});
    const transaction = decodeTransaction(result.transaction!);

    expect(transaction.inputs.length).toBe(1);
    expect(transaction.outputs.length).toBe(2);
    expect(transaction.outputs[0].satoshis).toBe(18000);
  })

  test('test sending bch with opreturn data', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    const result = await bch.send({...sendRequest, recipients: [
      {
        address: "bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv",
        amount: 18000 / 1e8
      }
    ], data: "hello"});
    const transaction = decodeTransaction(result.transaction!);

    expect(transaction.inputs.length).toBe(1);
    expect(transaction.outputs.length).toBe(3);
    expect(transaction.outputs[0].satoshis).toBe(0);
    expect(transaction.outputs[0].data!.length).toBe(1);
    expect(transaction.outputs[0].data![0]).toBe("hello");
  })

  test('test failures', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    {
      const result = await bch.send({...sendRequest, recipients: [
        {
          address: "bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv",
          amount: 1.09994649
        }
      ]});
      expect(result.success).toBe(false);
      expect(result.error).toContain("not enough balance in sender");
      expect(result.error).toContain("to cover the send amount");
    }

    {
      const result = await bch.send({...sendRequest, recipients: [
        {
          address: "bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv",
          amount: 0.09995032
        }
      ]});
      expect(result.success).toBe(false);
      expect(result.error).toContain("not enough balance in sender");
      expect(result.error).toContain("to cover the fee");
    }

    {
      const result = await bch.send({...sendRequest, recipients: [{
        amount: 0.09994649,
        address: "asdf",
      }]});
      expect(result.success).toBe(false);
      expect(result.error).toContain("recipient should have a valid BCH address");
    }
  })
});

describe('feeFunder', () => {
  test('test sending bch, wif funder', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    const handle = "bchtest:qrsk8fxge6jhdtxy6v2khy6gxdmcq6mffc0mlfsnmv";
    setupAxiosMock(`utxo/bch/${handle}/`, feeFunderUtxosResponse, bch._api);

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    const result = await bch.send({...sendRequest, recipients: [{
      address: tokenSendRequest.recipients[0].address,
      amount: 50000 / 1e8,
    }], feeFunder: {
      address: "bchtest:qrsk8fxge6jhdtxy6v2khy6gxdmcq6mffc0mlfsnmv",
      wif: "cNaTiGGvkD7Xax9Q3XEbDWmnTAKGPjwYtpz52V94F65S4FgBmAnM"
    }});
    const transaction = decodeTransaction(result.transaction!);
    expect(transaction.inputs.length).toBe(2);
    // 1 for recipient, 1 for change, 1 for funder change
    expect(transaction.outputs.length).toBe(3);
  })

  test('test sending bch, mnemonic funder', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    const feeFunder = {
      walletHash: "b955983e994603dd8a73b2869450e32f77bb0c8b2063ba5cd61e8186c51705ba",
      mnemonic: "code tiger mandate observe slab dad ability desert subject slide mother excuse",
      derivationPath: "m/44'/145'/0'"
    };

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    setupAxiosMock(`utxo/wallet/${feeFunder.walletHash}/`, feeFunderUtxosResponse, bch._api);

    const result = await bch.send({...sendRequest, recipients: [{
      address: tokenSendRequest.recipients[0].address,
      amount: 50000 / 1e8,
    }], feeFunder: feeFunder});
    const transaction = decodeTransaction(result.transaction!);
    expect(transaction.inputs.length).toBe(2);
    // 1 for recipient, 1 for change, 1 for funder change
    expect(transaction.outputs.length).toBe(3);
  })

  test('test sending bch, no funder utxos', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    const feeFunder = {
      walletHash: "b955983e994603dd8a73b2869450e32f77bb0c8b2063ba5cd61e8186c51705ba",
      mnemonic: "code tiger mandate observe slab dad ability desert subject slide mother excuse",
      derivationPath: "m/44'/145'/0'"
    };

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    setupAxiosMock(`utxo/wallet/${feeFunder.walletHash}/`, feeFunderNoUtxosResponse, bch._api);

    const result = await bch.send({...sendRequest, recipients: [{
      address: tokenSendRequest.recipients[0].address,
      amount: 50000 / 1e8,
    }], feeFunder: feeFunder});
    expect(result.success).toBe(false);
    expect(result.error).toContain("not enough balance in fee funder");
  })

  test('test sending bch, too many funder utxos', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    const feeFunder = {
      walletHash: "b955983e994603dd8a73b2869450e32f77bb0c8b2063ba5cd61e8186c51705ba",
      mnemonic: "code tiger mandate observe slab dad ability desert subject slide mother excuse",
      derivationPath: "m/44'/145'/0'"
    };

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    setupAxiosMock(`utxo/wallet/${feeFunder.walletHash}/`, feeFunderTooManyUtxosResponse, bch._api);

    const result = await bch.send({...sendRequest, recipients: [{
      address: tokenSendRequest.recipients[0].address,
      amount: 50000 / 1e8,
    }], feeFunder: feeFunder});
    expect(result.success).toBe(false);
    expect(result.error).toContain("UTXOs of your fee funder are thinly spread out which can cause inaccurate fee computation");
  })

  test('test sending bch, fee funder is sender', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    const result = await bch.send({...sendRequest, feeFunder: sendRequest.sender });
    expect(result.success).toBe(false);
    expect(result.error).toContain("Using `feeFunder` same as `sender` is not supported");
  })
});


describe('tokens', () => {
  test('test sending tokens, no utxos', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    setupAxiosMock(`utxo/wallet/${walletHash}/?is_cashtoken=true`, emptyTokensResponse, bch._api);

    const result = await bch.send(tokenNFTSendRequest);
    expect(result.success).toBe(false);
    expect(result.error).toContain("no suitable utxos were found to spend token");
  })

  test('test sending nft tokens, wif sender', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const handle = "bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv";

    setupAxiosMock(`utxo/bch/${handle}/`, utxosResponse, bch._api);
    setupAxiosMock(`utxo/ct/${handle}/?is_cashtoken=true`, tokensResponse, bch._api);

    const result = await bch.send({...tokenNFTSendRequest, sender: {
      address: "bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv",
      wif: "cPVDKBRg4qgpqUd86KvPU4gyA3YjCYGmuyMrcsSN479WUFS6dy29"
    }});
    expect(result.success).toBe(true);
    const transaction = decodeTransaction(result.transaction!);
    expect(transaction.inputs.length).toBe(2);
    expect(transaction.outputs.length).toBe(2);
    expect(transaction.outputs[0].token!.commitment).toBe("");
    expect(transaction.outputs[0].token!.capability).toBe("minting");
  })

  test('test sending nft tokens', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    setupAxiosMock(`utxo/wallet/${walletHash}/?is_cashtoken=true`, tokensResponse, bch._api);

    const result = await bch.send(tokenNFTSendRequest);
    expect(result.success).toBe(true);
    const transaction = decodeTransaction(result.transaction!);
    expect(transaction.inputs.length).toBe(2);
    expect(transaction.outputs.length).toBe(2);
    expect(transaction.outputs[0].token!.commitment).toBe("");
    expect(transaction.outputs[0].token!.capability).toBe("minting");
  })

  test('test sending ft tokens', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    setupAxiosMock(`utxo/wallet/${walletHash}/?is_cashtoken=true`, tokensResponse, bch._api);

    const result = await bch.send(tokenSendRequest);
    expect(result.success).toBe(true);
    const transaction = decodeTransaction(result.transaction!);
    expect(transaction.inputs.length).toBe(2);
    expect(transaction.outputs.length).toBe(3);
  })

  test('test sending ft tokens, not enough', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    setupAxiosMock(`utxo/wallet/${walletHash}/?is_cashtoken=true`, tokensResponse, bch._api);

    const result = await bch.send({...tokenSendRequest, recipients: [{
      address: tokenSendRequest.recipients[0].address,
      tokenAmount: 11n
    }]});
    expect(result.success).toBe(false);
    expect(result.error).toContain("not enough fungible token amount available to send");
  })

  test('test sending ft tokens, 0 amount', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    setupAxiosMock(`utxo/wallet/${walletHash}/?is_cashtoken=true`, tokensResponse, bch._api);

    const result = await bch.send({...tokenSendRequest, recipients: [{
      address: tokenSendRequest.recipients[0].address,
      tokenAmount: 0n
    }]});
    expect(result.success).toBe(false);
    expect(result.error).toContain("can not send 0 fungible tokens");
  })

  test('test sending ft tokens, undefined amount', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";

    setupAxiosMock(`utxo/wallet/${walletHash}/`, utxosResponse, bch._api);
    setupAxiosMock(`utxo/wallet/${walletHash}/?is_cashtoken=true`, tokensResponse, bch._api);

    const result = await bch.send({...tokenSendRequest, recipients: [{
      address: tokenSendRequest.recipients[0].address,
      tokenAmount: undefined
    }]});
    expect(result.success).toBe(false);
    expect(result.error).toContain("can not send 0 fungible tokens");
  })

  test('getCashtokensUtxos sends server-side selection params for FT', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    const tokenId = tokenSendRequest.token.tokenId;
    const getSpy = jest.spyOn(bch._api, 'get').mockResolvedValue(
      { data: tokensResponse } as unknown as AxiosResponse,
    );

    await bch.getCashtokensUtxos(
      `wallet:${walletHash}`,
      { tokenId, amount: 5n },
      { maxInputs: 2, order: 'desc' },
    );

    expect(getSpy).toHaveBeenCalledWith(`utxo/wallet/${walletHash}/${tokenId}/`, {
      params: {
        is_cashtoken: true,
        confirmed: undefined,
        amount: '5',
        max_inputs: 2,
        order: 'desc',
      },
    });
  })

  test('getCashtokensUtxos identifies NFT selection requests', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    const tokenId = tokenNFTSendRequest.token.tokenId;
    const getSpy = jest.spyOn(bch._api, 'get').mockResolvedValue(
      { data: tokensResponse } as unknown as AxiosResponse,
    );

    await bch.getCashtokensUtxos(
      `wallet:${walletHash}`,
      { tokenId, capability: 'minting', commitment: '' },
      { maxInputs: 2, order: 'desc' },
    );

    expect(getSpy).toHaveBeenCalledWith(`utxo/wallet/${walletHash}/${tokenId}/`, {
      params: {
        is_cashtoken: true,
        confirmed: undefined,
        is_cashtoken_nft: true,
        max_inputs: 2,
        order: 'desc',
      },
    });
  })

  test('send forwards utxoSelection to CashToken and BCH fee UTXO queries', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    const tokenId = tokenSendRequest.token.tokenId;
    const ftUtxo = tokensResponse.utxos.find((utxo) => utxo.tokenid === tokenId)!;

    setupAxiosMock(
      `utxo/wallet/${walletHash}/${tokenId}/?is_cashtoken=true&amount=5&max_inputs=2&order=desc`,
      { valid: true, wallet: walletHash, utxos: [{ ...ftUtxo, amount: 5 }] },
      bch._api,
    );
    setupAxiosMock(
      `utxo/wallet/${walletHash}/?amount=1000&max_inputs=2&order=desc`,
      { valid: true, wallet: walletHash, utxos: [utxosResponse.utxos[0]] },
      bch._api,
    );

    const result = await bch.send({
      ...tokenSendRequest,
      recipients: [{
        address: 'bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv',
        tokenAmount: 5n,
      }],
      token: { tokenId },
      utxoSelection: { maxInputs: 2, order: 'desc' },
    });

    expect(result).toMatchObject({ success: true });
    const transaction = decodeTransaction(result.transaction!);
    expect(transaction.inputs.length).toBe(2);
  })

  test('getCashtokensUtxos rejects non-positive maxInputs before requesting', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    const getSpy = jest.spyOn(bch._api, 'get');

    await expect(
      bch.getCashtokensUtxos(
        `wallet:${walletHash}`,
        { tokenId: tokenSendRequest.token.tokenId, amount: 5n },
        { maxInputs: 0 },
      )
    ).rejects.toThrow('maxInputs must be a positive integer');
    expect(getSpy).not.toHaveBeenCalled();
  })

  test('send fails when selected FT UTXOs do not cover the send amount', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    const tokenId = tokenSendRequest.token.tokenId;
    const ftUtxo = tokensResponse.utxos.find((utxo) => utxo.tokenid === tokenId)!;

    setupAxiosMock(
      `utxo/wallet/${walletHash}/${tokenId}/?is_cashtoken=true&amount=5&max_inputs=2&order=desc`,
      { valid: true, wallet: walletHash, utxos: [{ ...ftUtxo, amount: 3 }] },
      bch._api,
    );

    const result = await bch.send({
      ...tokenSendRequest,
      recipients: [{
        address: 'bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv',
        tokenAmount: 5n,
      }],
      token: { tokenId },
      utxoSelection: { maxInputs: 2, order: 'desc' },
    });

    expect(result).toMatchObject({
      success: false,
      error: expect.stringContaining('not enough fungible token amount available to send'),
    });
  })

  test('send skips CashToken selection for a specific NFT outpoint', async () => {
    const bch = new BCH("https://chipnet.watchtower.cash/api/", true);
    const walletHash = "f77bb0c8b2063ba5cd61e8186c51705bab955983e994603dd8a73b2869450e32";
    const tokenId = tokenNFTSendRequest.token.tokenId;
    const nftUtxo = tokensResponse.utxos.find((utxo) =>
      utxo.tokenid === tokenId && utxo.capability === 'minting' && utxo.commitment === ''
    )!;

    setupAxiosMock(`utxo/wallet/${walletHash}/?is_cashtoken=true`, tokensResponse, bch._api);
    setupAxiosMock(
      `utxo/wallet/${walletHash}/?amount=1000&max_inputs=2&order=desc`,
      { valid: true, wallet: walletHash, utxos: [utxosResponse.utxos[0]] },
      bch._api,
    );

    const result = await bch.send({
      ...tokenNFTSendRequest,
      recipients: [{
        address: 'bchtest:qzy2xp7p0sxpkspgpmgud5y060uw8d5w6y94n2hxxv',
      }],
      token: {
        tokenId,
        capability: 'minting',
        commitment: '',
        txid: nftUtxo.txid,
        vout: nftUtxo.vout,
      },
      utxoSelection: { maxInputs: 2, order: 'desc' },
    });

    expect(result.success).toBe(true);
    const transaction = decodeTransaction(result.transaction!);
    expect(transaction.inputs.length).toBe(2);
  })
});

