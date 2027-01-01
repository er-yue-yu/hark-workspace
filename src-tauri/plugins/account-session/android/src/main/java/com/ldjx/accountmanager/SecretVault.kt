package com.ldjx.accountmanager

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * 精简版凭据加密（Android）：敏感表 payload 用 Android Keystore 里的
 * AES-256-GCM 密钥加密落盘，密钥不出 Keystore、无主密码，对应桌面端
 * Windows DPAPI。Rust 存储层经 JNI 同步调用 encrypt/decrypt。
 *
 * 密文格式：12 字节 IV + GCM 密文（含 tag）。失败一律返回 null，
 * 由 Rust 侧决定保持明文（加密失败）或报错停写（解密失败），不丢数据。
 * 卸载重装/换签名后 Keystore 密钥随应用数据清除，旧密文解不开，
 * decrypt 返回 null，Rust 侧给出可读提示。
 */
object SecretVault {
    private const val KEY_ALIAS = "maam_secret_v1"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val GCM_TAG_BITS = 128
    private const val IV_BYTES = 12

    private val lock = Any()

    private fun secretKey(): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keyStore.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let {
            return it.secretKey
        }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true)
                .build()
        )
        return generator.generateKey()
    }

    @JvmStatic
    fun encrypt(plain: ByteArray): ByteArray? = synchronized(lock) {
        runCatching {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, secretKey())
            val iv = cipher.iv ?: return@runCatching null
            if (iv.size != IV_BYTES) return@runCatching null
            iv + cipher.doFinal(plain)
        }.getOrNull()
    }

    @JvmStatic
    fun decrypt(blob: ByteArray): ByteArray? = synchronized(lock) {
        runCatching {
            if (blob.size <= IV_BYTES) return@runCatching null
            val iv = blob.copyOfRange(0, IV_BYTES)
            val cipherText = blob.copyOfRange(IV_BYTES, blob.size)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
            cipher.doFinal(cipherText)
        }.getOrNull()
    }
}
