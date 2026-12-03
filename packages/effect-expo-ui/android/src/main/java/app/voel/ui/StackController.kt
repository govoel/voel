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

  fun applyCommand(requested: List<String>, commandRevision: Int, retained: List<String>): Result<Unit> {
    if (commandRevision < revision) return Result.success(Unit)
    val retainedIds = retained.toSet()
    if (requested.firstOrNull() != path.first() || requested.distinct().size != requested.size ||
      retained.firstOrNull() != path.first() || retainedIds.size != retained.size || !retainedIds.containsAll(requested)) {
      return Result.failure(IllegalArgumentException("Expected unique paths with the same root and retained coverage; reset by mounting a new stack"))
    }
    // Ordered retained props acknowledge exits even when no new command is issued.
    removed.retainAll(retainedIds)
    exited.retainAll(retainedIds)
    if (commandRevision > revision) {
      revision = commandRevision
      // Filter before retiring: a delayed command cannot undo native Back.
      moveTo(requested.filterNot { it in removed })
    }
    // Push and pop may coalesce into one render: release retained entries that
    // never reached native history, as well as entries that really departed.
    if (removed.addAll(retained.filterNot { it in path })) publish()
    finishUncomposed()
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
