// The key that protects tokens and device keys at rest: 32 random bytes in <config>/server/secret.key, made once (mode 0600).
// It sits beside the data it protects, so it guards against a stray copy of one file, not against someone who owns the config folder.
import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type {SecretBox} from '../../packages/engine/cloud/accounts.js'

const IV = 12
const TAG = 16

function loadKey(file: string): Buffer {
  try {
    const key = fs.readFileSync(file)
    if (key.length === 32) return key
    throw new Error('The secret key file is damaged. Restore it from a backup of the config folder.')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const key = randomBytes(32)
  fs.mkdirSync(path.dirname(file), {recursive: true})
  try {
    fs.writeFileSync(file, key, {mode: 0o600, flag: 'wx'})
    return key
  } catch (error) {
    // another start made it first
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return loadKey(file)
    throw error
  }
}

/** AES-256-GCM: the blob is a random IV, the auth tag, then the ciphertext. */
export function fileSecretBox(keyFile: string): SecretBox {
  const key = loadKey(keyFile)
  return {
    available: () => true,
    encrypt(plain) {
      const iv = randomBytes(IV)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), body])
    },
    decrypt(blob) {
      if (blob.length < IV + TAG) throw new Error('The stored secret is damaged.')
      const decipher = createDecipheriv('aes-256-gcm', key, blob.subarray(0, IV))
      decipher.setAuthTag(blob.subarray(IV, IV + TAG))
      return Buffer.concat([decipher.update(blob.subarray(IV + TAG)), decipher.final()]).toString('utf8')
    },
  }
}
