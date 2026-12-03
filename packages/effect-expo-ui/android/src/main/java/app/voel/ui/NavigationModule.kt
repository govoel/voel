package app.voel.ui

import android.util.Log
import androidx.compose.foundation.focusGroup
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.navigationevent.NavigationEventDispatcherOwner
import androidx.navigationevent.compose.LocalNavigationEventDispatcherOwner
import androidx.navigation3.runtime.NavEntry
import androidx.navigation3.runtime.rememberDecoratedNavEntries
import androidx.navigation3.runtime.rememberSaveableStateHolderNavEntryDecorator
import androidx.navigation3.scene.NavigationBackHandler
import androidx.navigation3.scene.SinglePaneSceneStrategy
import androidx.navigation3.scene.rememberNavigationEventState
import androidx.navigation3.scene.rememberSceneState
import androidx.navigation3.ui.NavDisplay
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.views.ComposeProps
import expo.modules.kotlin.views.FunctionalComposableScope
import expo.modules.kotlin.views.OptimizedComposeProps
import expo.modules.ui.ExpoUIView
import expo.modules.ui.findChildSlotView
import expo.modules.ui.renderSlot
import java.io.Serializable

class NavigationModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VoelNavigation")
    ExpoUIView<NavigationProps>("Stack") {
      val onNavigation by Event<NavigationSnapshot>()
      Content { props -> StackContent(props) { onNavigation(it) } }
    }
  }
}

@OptimizedComposeProps
data class NavigationProps(
  val commandPath: List<String> = listOf("home"),
  val retainedPath: List<String> = listOf("home"),
  val commandRevision: Int = 0,
  val activity: String = "active"
) : ComposeProps

data class NavigationSnapshot(
  @Field val path: List<String>,
  @Field val removed: List<String>,
  @Field val exited: List<String>
) : Record, Serializable

@Composable
private fun FunctionalComposableScope.StackContent(
  props: NavigationProps,
  onNavigation: (NavigationSnapshot) -> Unit
) {
  val notify by rememberUpdatedState(onNavigation)
  val focus = LocalFocusManager.current
  val keyboard = LocalSoftwareKeyboardController.current
  var nativePath by remember { mutableStateOf(props.commandPath) }
  val controller = remember {
    StackController(props.commandPath, props.retainedPath, {
      if (nativePath != it) {
        focus.clearFocus(force = true)
        keyboard?.hide()
      }
      nativePath = it
    }, { path, removed, exited ->
      notify(NavigationSnapshot(path, removed, exited))
    })
  }
  // Only explicit, versioned commands can change native state. Model observations cannot.
  LaunchedEffect(props.commandRevision, props.retainedPath) {
    controller.applyCommand(props.commandPath, props.commandRevision, props.retainedPath)
      .onFailure { Log.e("VoelNavigation", "Rejected stack command", it) }
  }
  LaunchedEffect(props.activity) {
    if (props.activity != "active") {
      focus.clearFocus(force = true)
      keyboard?.hide()
    }
  }
  val entries = rememberDecoratedNavEntries(
    backStack = nativePath,
    entryDecorators = listOf(rememberSaveableStateHolderNavEntryDecorator()),
    entryProvider = { key ->
      NavEntry(key) {
        DisposableEffect(key) {
          controller.entered(key)
          // NavDisplay keeps the outgoing composition until its transition completes.
          onDispose { controller.left(key) }
        }
        findChildSlotView(view, "screen:$key")?.renderSlot()
      }
    }
  )
  val scenes = rememberSceneState(entries, listOf(SinglePaneSceneStrategy()), onBack = controller::back)
  val navigation = rememberNavigationEventState(scenes)
  val owner = LocalNavigationEventDispatcherOwner.current
    ?: checkNotNull(appContext.currentActivity as? NavigationEventDispatcherOwner)
  // Do not leak Activity's dispatcher into dialog-window content.
  if (props.activity == "active") {
    CompositionLocalProvider(LocalNavigationEventDispatcherOwner provides owner) {
      NavigationBackHandler(scenes, navigation, onBackCompleted = controller::back)
    }
  }
  // Background content is still drawn: block pointer/focus/accessibility separately.
  // Hidden content stays composed but is not placed. Alpha/zIndex is insufficient.
  val interaction = if (props.activity == "active") Modifier else Modifier
    .clearAndSetSemantics {}
    .pointerInput(Unit) {
      awaitPointerEventScope {
        while (true) {
          awaitPointerEvent(PointerEventPass.Initial).changes.forEach { it.consume() }
        }
      }
    }
  NavDisplay(scenes, navigation, modifier = interaction
    .focusProperties { onEnter = { if (props.activity != "active") cancelFocusChange() } }
    .focusGroup()
    .layout { measurable, constraints ->
      val placeable = measurable.measure(constraints)
      layout(placeable.width, placeable.height) {
        if (props.activity != "hidden") placeable.placeRelative(0, 0)
      }
    })
}
