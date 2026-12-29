import { bytesToUtf8, u8, utf8ToBytes } from '@noble/ciphers/utils'
import { randomBytes } from '@noble/ciphers/webcrypto'
import { secp256k1 } from '@noble/curves/secp256k1'
import { ECIES } from './ecies'

describe('ECIES', () => {
  describe('encrypt', () => {
    it('should encrypt a message without error', () => {
      const privKey = randomBytes(32)
      const pubKey = secp256k1.getPublicKey(privKey, false).slice(1)
      const message = Buffer.from('foo')

      expect(() => ECIES.Encrypt(pubKey, message)).not.toThrow()
    })
    it('should throw an error if priv key is given', () => {
      const privKey = randomBytes(32)
      const message = Buffer.from('foo')

      expect(() => ECIES.Encrypt(privKey, message)).toThrow()
    })

    it('should not regress', () => {
      // snapshot generated on master at commit=4861e71d0
      // with message='foo'
      // and privkey='f353837781491b9ded31b6cb669c867e4c91f0ccfdaa85db4b1f0a814bc060c5'
      const snapshotPrivKey = u8(
        Buffer.from('f353837781491b9ded31b6cb669c867e4c91f0ccfdaa85db4b1f0a814bc060c5', 'hex')
      )
      const snapshotEncrypted = Buffer.from(
        '0487d78806c22bc7a5dd5ab38b02fb7ef48220648b6dd815b7ea3466c0270ebfe17aafece9af8f1c827ae9c47bac4215cd344afd94132581f4d789f8715a429d5c5c2dc365496750655bcd1c29445b118967cf790bb46b6a708ff1b3e82982173d98546ae6f228260913572127dc38a015386cb8',
        'hex'
      )
      expect(bytesToUtf8(ECIES.Decrypt(snapshotPrivKey, snapshotEncrypted))).toEqual('foo')
    })
  })

  describe('roundtrip', () => {
    it('should return the same plaintext after roundtrip', () => {
      const plaintext = 'spam'
      const privKey = randomBytes(32)
      const pubKey = secp256k1.getPublicKey(privKey, false).slice(1)
      const encrypted = ECIES.Encrypt(pubKey, utf8ToBytes(plaintext))
      const decrypted = ECIES.Decrypt(Buffer.from(privKey), encrypted)

      expect(bytesToUtf8(decrypted)).toEqual(plaintext)
    })

    it('should only decrypt if correct priv key is given', () => {
      const plaintext = Buffer.from('spam')
      const privKey = randomBytes(32)
      const pubKey = secp256k1.getPublicKey(privKey, false).slice(1)
      const fakePrivKey = randomBytes(32)
      const encrypted = ECIES.Encrypt(pubKey, plaintext)

      expect(() => ECIES.Decrypt(fakePrivKey, encrypted)).toThrow()
    })

    it('should be able to encrypt and decrypt a longer message (1024 bytes)', () => {
      const plaintext = randomBytes(1024)
      const privKey = randomBytes(32)
      const pubKey = secp256k1.getPublicKey(privKey, false).slice(1)
      const encrypted = ECIES.Encrypt(pubKey, plaintext)
      const decrypted = ECIES.Decrypt(privKey, encrypted)

      expect(decrypted).toEqual(plaintext)
    })

    describe('leading-zero shared secret compatibility', () => {
      const privKey = u8(
        Buffer.from('1111111111111111111111111111111111111111111111111111111111111111', 'hex')
      )
      const wrongPrivKey = u8(
        Buffer.from('2222222222222222222222222222222222222222222222222222222222222222', 'hex')
      )
      // Ephemeral key 0x6d (109) yields shared x = 00efae9a... (1 leading zero byte).
      const oneZeroV6 = Buffer.from(
        '0432d31c222f8f6f0ef86f7c98d3a3335ead5bcd32abdd94289fe4d3091aa824bf5f3032f5892156e39ccd3d7915b9e1da2e6dac9e6f26e961118d14b8462e16610102030405060708090a0b0c0d0e0f109965ace7f59fc9bf55a6c2f371a47e2857b167fd5d97cdc82aa3221c2137e6f3d0dcf6dbc3387b73611cf48478',
        'hex'
      )
      const oneZeroV7 = Buffer.from(
        '0432d31c222f8f6f0ef86f7c98d3a3335ead5bcd32abdd94289fe4d3091aa824bf5f3032f5892156e39ccd3d7915b9e1da2e6dac9e6f26e961118d14b8462e16610102030405060708090a0b0c0d0e0f1029620158fcd6c27d04938734e0e8fe4c226d7c1c96bc91a889f2017943593a70ccd73b085639f6fb7b0a7d6e28',
        'hex'
      )
      // Ephemeral key 0x015b07 (88839) yields shared x = 00008b78... (2 leading zero bytes).
      const twoZeroV6 = Buffer.from(
        '04425e229a267fb3c73bd6b1d8388d6897cc29d643aaf223e9cc2e533e6bf8bf08f3d2a09523f038c11ececadbee05f1189aba24734631f107876e0128710fdcef1112131415161718191a1b1c1d1e1f20d23b05e62db89737c53595a1c0849b1c1c90348ccd86a66a9cae78146cf15df44169d07444a69ace82ba741395d3',
        'hex'
      )
      // Ephemeral key 0x01 yields shared x = 4f355bdc... (no leading zero byte).
      const controlV7 = Buffer.from(
        '0479be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b82122232425262728292a2b2c2d2e2f309dd1fbb717dda3fa35c5c7817b085e430ca5d1a8c7dd6990c9d3eec20b4f4d9311c6f7a8685661d49ee6dc',
        'hex'
      )

      it('decrypts a legacy 6.x ciphertext whose shared x has one leading zero byte', () => {
        expect(bytesToUtf8(ECIES.Decrypt(privKey, oneZeroV6))).toEqual('legacy-1-zero')
      })

      it('decrypts a 7+ ciphertext whose shared x has one leading zero byte', () => {
        expect(bytesToUtf8(ECIES.Decrypt(privKey, oneZeroV7))).toEqual('modern-1-zero')
      })

      it('decrypts a legacy 6.x ciphertext whose shared x has multiple leading zero bytes', () => {
        expect(bytesToUtf8(ECIES.Decrypt(privKey, twoZeroV6))).toEqual('legacy-2-zeros')
      })

      it('decrypts a control ciphertext without leading zero bytes', () => {
        expect(bytesToUtf8(ECIES.Decrypt(privKey, controlV7))).toEqual('control-msg')
      })

      it('rejects a wrong private key on both legacy and 7+ ciphertexts', () => {
        expect(() => ECIES.Decrypt(wrongPrivKey, oneZeroV6)).toThrow('MAC mismatch')
        expect(() => ECIES.Decrypt(wrongPrivKey, oneZeroV7)).toThrow('MAC mismatch')
        expect(() => ECIES.Decrypt(wrongPrivKey, twoZeroV6)).toThrow('MAC mismatch')
        expect(() => ECIES.Decrypt(wrongPrivKey, controlV7)).toThrow('MAC mismatch')
      })
    })
  })
})

describe('AES128CTR', () => {
  describe('encrypt', () => {
    it('should encrypt a message without error', () => {
      const plaintext = Buffer.from('spam')
      const encKey = randomBytes(16)
      const macKey = randomBytes(16)
      const encrypted = ECIES.AES128EncryptAndHMAC(encKey, macKey, plaintext)
      expect(encrypted.length).toBeGreaterThanOrEqual(plaintext.length)
    })
  })

  describe('roundtrip', () => {
    it('should return the same plaintext after roundtrip', () => {
      const plaintext = Buffer.from('spam')
      const encKey = randomBytes(16)
      const macKey = randomBytes(16)
      const encrypted = ECIES.AES128EncryptAndHMAC(encKey, macKey, plaintext)
      const decrypted = ECIES.AES128DecryptAndHMAC(encKey, macKey, encrypted)
      expect(bytesToUtf8(decrypted)).toEqual(plaintext.toString())
    })

    it('should only decrypt if correct priv key is given', () => {
      const plaintext = Buffer.from('spam')
      const encKey = randomBytes(16)
      const macKey = randomBytes(16)
      const fakeKey = randomBytes(16)
      const encrypted = ECIES.AES128EncryptAndHMAC(encKey, macKey, plaintext)
      // console.info(encrypted.toString('hex').length)
      const decrypted = ECIES.AES128DecryptAndHMAC(fakeKey, macKey, encrypted)
      expect(plaintext.equals(decrypted)).toBe(false)
    })

    it('should be able to encrypt and decrypt a longer message (1024 bytes)', () => {
      const plaintext = randomBytes(1024)
      const encKey = randomBytes(16)
      const macKey = randomBytes(16)
      const encrypted = ECIES.AES128EncryptAndHMAC(encKey, macKey, plaintext)
      const decrypted = ECIES.AES128DecryptAndHMAC(encKey, macKey, encrypted)
      expect(decrypted).toEqual(plaintext)
    })
  })

  describe('authentication', () => {
    it('should reject invalid mac', () => {
      try {
        const plaintext = Buffer.from('spam')
        const encKey = randomBytes(16)
        const macKey = randomBytes(16)
        const fakeKey = randomBytes(16)
        const encrypted = ECIES.AES128EncryptAndHMAC(encKey, macKey, plaintext)
        ECIES.AES128DecryptAndHMAC(encKey, fakeKey, encrypted)
        expect(true).toBe(false)
      } catch (e) {
        // Should in fact throw.
      }
    })
  })
})
