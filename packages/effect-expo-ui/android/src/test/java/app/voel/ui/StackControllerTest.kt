package app.voel.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class StackControllerTest {
  @Test fun invalidCommandsReturnFailureWithoutChangingHistoryOrConsumingRevision() {
    val controller = StackController(listOf("root"), listOf("root"), {}, { _, _, _ -> })
    assertTrue(controller.applyCommand(emptyList(), 4).isFailure)
    assertTrue(controller.applyCommand(listOf("other"), 4).isFailure)
    assertTrue(controller.applyCommand(listOf("root", "root"), 4).isFailure)
    assertEquals(listOf("root"), controller.path)
    assertTrue(controller.applyCommand(listOf("root", "detail"), 1).isSuccess)
    assertEquals(listOf("root", "detail"), controller.path)
  }
  @Test fun twoBacksDoNotWaitForJavascript() {
    val states = mutableListOf<List<String>>()
    val removed = mutableListOf<List<String>>()
    val controller = StackController(listOf("root", "first", "second"), listOf("root", "first", "second"),
      { states.add(it) }, { _, gone, _ -> removed.add(gone) })
    controller.applyCommand(controller.path, 0)
    controller.entered("second")
    controller.back()
    controller.back()
    assertEquals(listOf("root"), controller.path)
    assertEquals(listOf("second", "first"), removed.last())
    // An echo of the original props has no authority to undo native navigation.
    controller.applyCommand(listOf("root", "first", "second"), 0)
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
    controller.applyCommand(controller.path, 0)
    controller.back()
    controller.applyCommand(listOf("root", "old", "fresh"), 1)
    assertEquals(listOf("root", "fresh"), controller.path)
  }

  @Test fun remountReleasesExitsFromAnInterruptedOldTransition() {
    val exits = mutableListOf<List<String>>()
    val controller = StackController(listOf("root"), listOf("root", "old"), {}, { _, _, done -> exits.add(done) })
    controller.applyCommand(listOf("root"), 3)
    assertEquals(listOf("root"), controller.path)
    assertEquals(listOf("old"), exits.last())
  }
}
