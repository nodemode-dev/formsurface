package ai.nodemode.formsurface

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream

object Files {
    private const val NAME_MAX = 80
    private const val SIZE_MAX = 1L shl 30
    private val unsafe = Regex("[^A-Za-z0-9 ._-]")
    private val known = listOf(".glb", ".gltf", ".obj", ".fbx", ".usd", ".usda", ".usdc", ".usdz", ".ply", ".dae")
    private val byType = mapOf(
        "model/gltf-binary" to ".glb",
        "model/gltf+json" to ".gltf",
        "model/obj" to ".obj",
        "model/vnd.usdz+zip" to ".usdz",
        "model/vnd.collada+xml" to ".dae",
    )

    fun home(context: Context): File = context.filesDir.canonicalFile

    fun data(context: Context): File = File(home(context), "FormSurface").canonicalFile

    fun inside(context: Context, path: String): File? {
        val file = runCatching { File(path).canonicalFile }.getOrNull() ?: return null
        val root = data(context)
        return file.takeIf { it.exists() && it.path.startsWith(root.path + File.separator) }
    }

    fun displayName(context: Context, uri: Uri): String? = runCatching {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        }
    }.getOrNull() ?: uri.lastPathSegment?.substringAfterLast('/')

    private fun copyCapped(input: InputStream, out: OutputStream): Boolean {
        val buffer = ByteArray(64 * 1024)
        var total = 0L
        while (true) {
            val n = input.read(buffer)
            if (n < 0) return true
            total += n
            if (total > SIZE_MAX) return false
            out.write(buffer, 0, n)
        }
    }

    fun bringIn(context: Context, uri: Uri): File? = runCatching {
        if (uri.scheme != ContentResolver.SCHEME_CONTENT) return null
        val given = displayName(context, uri)?.let { unsafe.replace(it, "_").trim('.', ' ') }.orEmpty()
        val type = context.contentResolver.getType(uri)?.lowercase()
        val ext = known.firstOrNull { given.lowercase().endsWith(it) } ?: byType[type] ?: return null
        val stem = given.removeSuffix(ext).removeSuffix(ext.uppercase()).ifEmpty { "Mesh" }.take(NAME_MAX - 12)
        val folder = File(data(context), "meshes").apply { mkdirs() }
        var target = File(folder, "$stem$ext")
        var n = 2
        while (target.exists()) target = File(folder, "$stem ($n)$ext").also { n++ }
        val kept = try {
            context.contentResolver.openInputStream(uri)?.use { input -> FileOutputStream(target).use { copyCapped(input, it) } } == true
        } catch (e: Exception) {
            false
        }
        if (!kept) {
            target.delete()
            return null
        }
        target
    }.getOrNull()

    fun copyOut(context: Context, file: File, uri: Uri): Boolean = runCatching {
        context.contentResolver.openOutputStream(uri, "wt")?.use { out -> FileInputStream(file).use { it.copyTo(out) } } != null
    }.getOrDefault(false)

    fun writeOut(context: Context, bytes: ByteArray, uri: Uri): Boolean = runCatching {
        context.contentResolver.openOutputStream(uri, "wt")?.use { it.write(bytes) } != null
    }.getOrDefault(false)

    fun copyFolder(context: Context, folder: File, tree: Uri): Int = runCatching {
        val parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
        var copied = 0
        for (file in folder.listFiles().orEmpty().filter { it.isFile }.sortedBy { it.name }) {
            val made = DocumentsContract.createDocument(context.contentResolver, parent, "application/octet-stream", file.name) ?: continue
            if (copyOut(context, file, made)) copied++
        }
        copied
    }.getOrDefault(0)
}
