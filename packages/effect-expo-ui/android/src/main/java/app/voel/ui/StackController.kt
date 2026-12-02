package app.voel.ui

// UI-thread state. This class has no Compose dependency and its protocol is unit tested.
internal class StackController(
  initialPath: List<String>,
  retainedPath: List<String>,
  private val pathChanged: (List<String>) -> Unit,
  private val snapshot: (List<String>, List<String>, List<String>) -> Unit
) {
  var path: List<String> = initialPath
    private set
  private var revision = -1
  // A fresh native instance has no old transition to finish. Release any JS-retained exits.
  private val removed = retainedPath.filterNot { it in initialPath }.toCollection(linkedSetOf())
  private val exited = removed.toCollection(linkedSetOf())
  private val composed = mutableSetOf<String>()

  init { require(initialPath.isNotEmpty()) }

  fun applyCommand(requested: List<String>, commandRevision: Int): Result<Unit> {
    if (commandRevision <= revision) return Result.success(Unit)
    if (requested.firstOrNull() != path.first() || requested.distinct().size != requested.size) {
      return Result.failure(IllegalArgumentException("Expected a nonempty, unique path with the same root; reset by mounting a new stack"))
    }
    revision = commandRevision
    // A delayed JS command must not reinsert entries already popped by native Back.
    val next = requested.filterNot { it in removed }
    moveTo(next)
    return Result.success(Unit)
  }

  fun back() {
    if (path.size > 1) moveTo(path.dropLast(1))
  }

  fun entered(id: String) { composed.add(id) }

  fun left(id: String) {
    composed.remove(id)
    finishUncomposed()
  }

  private fun moveTo(next: List<String>) {
    removed.addAll(path.filterNot { it in next })
    path = next
    pathChanged(path)
    publish()
    finishUncomposed()
  }

  private fun finishUncomposed() {
    val finished = removed.filter { it !in composed && it !in exited }
    if (finished.isEmpty()) return
    exited.addAll(finished)
    publish()
  }

  private fun publish() = snapshot(path, removed.toList(), exited.toList())
}
