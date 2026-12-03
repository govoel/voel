package app.voel.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class StackControllerTest {
  @Test fun invalidCommandsReturnFailureWithoutChangingHistoryOrConsumingRevision() {
    val controller = StackController(listOf("root"), listOf("root"), {}, { _, _, _ -> })
    assertTrue(controller.applyCommand(emptyList(), 4, listOf("root")).isFailure)
    assertTrue(controller.applyCommand(listOf("other"), 4, listOf("other")).isFailure)
    assertTrue(controller.applyCommand(listOf("root", "root"), 4, listOf("root")).isFailure)
    assertEquals(listOf("root"), controller.path)
    assertTrue(controller.applyCommand(listOf("root", "detail"), 1, listOf("root", "detail")).isSuccess)
    assertEquals(listOf("root", "detail"), controller.path)
  }
  @Test fun twoBacksDoNotWaitForJavascript() {
    val states = mutableListOf<List<String>>()
    val removed = mutableListOf<List<String>>()
    val controller = StackController(listOf("root", "first", "second"), listOf("root", "first", "second"),
      { states.add(it) }, { _, gone, _ -> removed.add(gone) })
    controller.applyCommand(controller.path, 0, controller.path)
    controller.entered("second")
    controller.back()
    controller.back()
    assertEquals(listOf("root"), controller.path)
    assertEquals(listOf("second", "first"), removed.last())
    // An echo of the original props has no authority to undo native navigation.
    controller.applyCommand(listOf("root", "first", "second"), 0, listOf("root", "first", "second"))
    assertEquals(listOf("root"), controller.path)
  }

  @Test fun outgoingViewIsNotReleasedUntilItsCompositionEnds() {
    val exits = mutableListOf<List<String>>()
    val controller = StackController(listOf("root", "first"), listOf("root", "first"), {}, { _, _, done -> exits.add(done) })
    controller.entered("first")
    controller.back()
    assertTrue(exits.last().isEmpty())
    controller.left("first")
    assertEquals(listOf("first"), exits.last())
    controller.left("first")
    assertEquals(2, exits.size)
  }

  @Test fun newCommandCannotResurrectRetiredIds() {
    val controller = StackController(listOf("root", "old"), listOf("root", "old"), {}, { _, _, _ -> })
    controller.applyCommand(controller.path, 0, controller.path)
    controller.back()
    controller.applyCommand(listOf("root", "old", "fresh"), 1, listOf("root", "old", "fresh"))
    assertEquals(listOf("root", "fresh"), controller.path)
  }

  @Test fun remountReleasesExitsFromAnInterruptedOldTransition() {
    val exits = mutableListOf<List<String>>()
    val controller = StackController(listOf("root"), listOf("root", "old"), {}, { _, _, done -> exits.add(done) })
    controller.applyCommand(listOf("root"), 3, listOf("root", "old"))
    assertEquals(listOf("root"), controller.path)
    assertEquals(listOf("old"), exits.last())
  }

  @Test fun coalescedPushPopReleasesAnEntryNativeNeverReceived() {
    val exits = mutableListOf<List<String>>()
    val controller = StackController(listOf("root"), listOf("root"), {}, { _, _, done -> exits.add(done) })
    controller.applyCommand(listOf("root"), 0, listOf("root"))
    controller.applyCommand(listOf("root"), 2, listOf("root", "never-pushed"))
    assertEquals(listOf("never-pushed"), exits.last())
    assertEquals(listOf("root"), controller.path)
  }

  @Test fun unseenEntriesExitWithoutReleasingAStillComposedOutgoingEntry() {
    val exits = mutableListOf<List<String>>()
    val controller = StackController(listOf("root", "visible"), listOf("root", "visible"), {}, { _, _, done -> exits.add(done) })
    controller.entered("visible")
    controller.applyCommand(listOf("root"), 2, listOf("root", "visible", "unseen"))
    assertEquals(listOf("unseen"), exits.last())
    controller.left("visible")
    assertEquals(setOf("unseen", "visible"), exits.last().toSet())
  }

  @Test fun retainedAcknowledgementIsConsumedWithoutAnotherCommand() {
    val controller = StackController(listOf("root", "old"), listOf("root", "old"), {}, { _, _, _ -> })
    controller.applyCommand(controller.path, 0, controller.path)
    controller.back()
    controller.applyCommand(listOf("root"), 0, listOf("root"))
    controller.applyCommand(listOf("root", "old"), 1, listOf("root", "old"))
    assertEquals(listOf("root", "old"), controller.path)
  }

  @Test fun retirementHistoryIsBoundedByWhatJavascriptStillRetains() {
    var largest = 0
    val controller = StackController(listOf("root"), listOf("root"), {}, { _, gone, done -> largest = maxOf(largest, gone.size, done.size) })
    repeat(500) { revision ->
      val id = "entry-$revision"
      controller.applyCommand(listOf("root", id), revision, listOf("root", id))
      controller.entered(id)
      controller.back()
      controller.left(id)
      controller.applyCommand(listOf("root"), revision, listOf("root"))
    }
    assertEquals(1, largest)
  }

  @Test fun olderPropsCannotAcknowledgeANewerRetirement() {
    val controller = StackController(listOf("root", "old"), listOf("root", "old"), {}, { _, _, _ -> })
    controller.applyCommand(controller.path, 2, controller.path)
    controller.back()
    controller.applyCommand(listOf("root"), 1, listOf("root"))
    controller.applyCommand(listOf("root", "old", "fresh"), 3, listOf("root", "old", "fresh"))
    assertEquals(listOf("root", "fresh"), controller.path)
  }
}
