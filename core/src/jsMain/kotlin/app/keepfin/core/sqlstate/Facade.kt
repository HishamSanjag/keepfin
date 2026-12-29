@file:OptIn(ExperimentalJsExport::class)

package app.keepfin.core.sqlstate

import app.keepfin.core.sync.Interpretation
import app.keepfin.core.sync.JArr
import app.keepfin.core.sync.JNull
import app.keepfin.core.sync.JNum
import app.keepfin.core.sync.JStr
import app.keepfin.core.sync.Jv
import app.keepfin.core.sync.ByteSink
import app.keepfin.core.sync.Op
import app.keepfin.core.sync.installNativeSha
import app.keepfin.core.sync.OpDecode
import app.keepfin.core.sync.sha256Hex
import app.keepfin.core.sync.JBool
import app.keepfin.core.sync.OpTextReader
import app.keepfin.core.sync.StateWriter
import app.keepfin.core.sync.decodeOp
import app.keepfin.core.sync.encodeCanonical
import app.keepfin.core.sync.jObj
import app.keepfin.core.sync.judgeOp
import app.keepfin.core.sync.utf8LengthOrMinusOne

// The JavaScript surface of the SQL merge state (see packages/shared/core/sync.ts and packages/engine/sqlstate).

/** The statement catalog: a JSON array of SQL texts; a statement id is an index into it. */
@JsExport
fun sqlStateCatalog(): String = encodeCanonical(JArr(SqlState.catalog.map { JStr(it) }))

private fun param(p: Any?): Jv = when (p) {
    null -> JNull
    is String -> JStr(p)
    is Long -> JNum(p)
    is Int -> JNum(p.toLong())
    else -> throw IllegalArgumentException("unsupported SQL parameter")
}

/** The canonical bytes of the state a set of rows describes (see [SqlState.stateFromRows]). */
@JsExport
fun sqlStateBodyFromRows(rowsJson: String): ByteArray {
    val sink = ByteSink()
    StateWriter.write(sink, SqlState.stateFromRows(rowsJson))
    return sink.buf.copyOf(sink.size)
}

/**
 * The part file (sync spec 10.4) of [shard] for the rows of the tables that belong to that shard (see [SqlState.stateFromRows]),
 * with the library's [coverageJson] (actor to highest contiguous seq) and the largest clock [maxHlc]. Null for a name that is not a
 * shard. The host selects the rows by shard; the bytes equal what `partBytes` of an in-memory log with the same state gives.
 */
@JsExport
fun sqlStatePartFromRows(rowsJson: String, library: String, shard: String, coverageJson: String, maxHlc: String?): ByteArray? {
    val index = app.keepfin.core.sync.shardIndexOfName(shard)
    if (index < 0) return null
    installNativeSha()
    val coverage = LinkedHashMap<String, Long>()
    for ((actor, n) in (app.keepfin.core.sync.parseLoose(coverageJson) as app.keepfin.core.sync.JObj).members) coverage[actor] = (n as JNum).value
    val clock = maxHlc?.let { app.keepfin.core.sync.Hlc.parse(it) }
    return app.keepfin.core.sync.encodeFile(library, coverage, clock, app.keepfin.core.sync.SEMANTICS, SqlState.stateFromRows(rowsJson), shard, index, true)
}

/** The named statements the host runs: a JSON object from name to SQL (admission bookkeeping, projection inputs, songs). */
@JsExport
fun sqlStateQueries(): String = encodeCanonical(app.keepfin.core.sync.JObj(SqlState.queries.mapValues { JStr(it.value) }))
