package app

import android.annotation.SuppressLint
import android.content.Context
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.navigation3.runtime.NavEntry
import androidx.navigation3.runtime.NavEntryDecorator
import androidx.navigation3.runtime.rememberSaveableStateHolderNavEntryDecorator
import androidx.navigation3.ui.NavDisplay
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ComposableScope
import expo.modules.kotlin.views.ComposeProps
import expo.modules.kotlin.views.ExpoComposeView
import expo.modules.kotlin.views.OptimizedComposeProps
import expo.modules.ui.UIComposableScope

class NavStack : Module() {
    override fun definition() = ModuleDefinition {
        View(NavStackView::class) {
            Events("onDismissed", "onTransitionEnd")
        }
    }
}

@OptimizedComposeProps
data class NavStackProps(
    // The tab whose stack this is, empty for a sheet's.
    val tab: MutableState<String> = mutableStateOf("")
) : ComposeProps

class NavScreenKeyEvent(@Field val screenKey: Int) : Record

val LocalNavBack = compositionLocalOf<(() -> Unit)?> { null }

@SuppressLint("ViewConstructor")
class NavStackView(context: Context, appContext: AppContext) :
    ExpoComposeView<NavStackProps>(context, appContext) {
    override val props = NavStackProps()

    private val onDismissed by EventDispatcher<NavScreenKeyEvent>()
    private val onTransitionEnd by EventDispatcher<NavScreenKeyEvent>()

    private var childrenVersion by mutableIntStateOf(0)

    private val nativelyDismissed = mutableStateListOf<Int>()
    private val enteredBackStack = mutableSetOf<Int>()
    private val poppedEntries = mutableSetOf<Int>()
    private val reportedTransitionEnds = mutableSetOf<Int>()

    private val exitDecorator = NavEntryDecorator<Int>(
        onPop = { key ->
            poppedEntries.add(key as Int)
            reportEndedTransitions()
        },
        decorate = { entry -> entry.Content() }
    )

    override fun onComposableChildrenChanged() {
        super.onComposableChildrenChanged()
        childrenVersion++
    }

    private fun screens() = (0 until childCount).mapNotNull { getChildAt(it) as? NavScreenView }

    private fun reportEndedTransitions() {
        val screens = screens()
        for (screen in screens) {
            val key = screen.props.screenKey.value
            val gone = key in poppedEntries || key !in enteredBackStack
            if (screen.props.leaving.value && key !in reportedTransitionEnds && gone) {
                reportedTransitionEnds.add(key)
                onTransitionEnd(NavScreenKeyEvent(key))
            }
        }
        val keys = screens.map { it.props.screenKey.value }.toSet()
        enteredBackStack.retainAll(keys)
        poppedEntries.retainAll(keys)
        reportedTransitionEnds.retainAll(keys)
        nativelyDismissed.retainAll(keys)
    }

    @Composable
    override fun ComposableScope.Content() {
        @Suppress("UNUSED_EXPRESSION")
        childrenVersion
        val screens = screens()
        val backStack = screens
            .filter { !it.props.leaving.value && it.props.screenKey.value !in nativelyDismissed }
            .map { it.props.screenKey.value }
        enteredBackStack.addAll(backStack)
        SideEffect { reportEndedTransitions() }
        // A stack that leaves composition, like an unselected tab's, gets a new NavDisplay that never had its
        // old entries, so nothing would report their exits.
        DisposableEffect(Unit) { onDispose { enteredBackStack.clear() } }
        if (backStack.isEmpty()) {
            return
        }
        val back = {
            val key = backStack.last()
            if (backStack.size > 1 && key !in nativelyDismissed) {
                nativelyDismissed.add(key)
                onDismissed(NavScreenKeyEvent(key))
            }
        }

        NavDisplay(
            backStack = backStack,
            modifier = Modifier.fillMaxSize(),
            onBack = back,
            entryDecorators = listOf(rememberSaveableStateHolderNavEntryDecorator(), exitDecorator),
            entryProvider = { key ->
                // `onPop` gets the entry's content key, so make it the screen key.
                NavEntry(key, contentKey = key) {
                    val screen = screens().firstOrNull { it.props.screenKey.value == key } ?: return@NavEntry
                    CompositionLocalProvider(LocalNavBack provides if (key == backStack.first()) null else back) {
                        with(UIComposableScope()) {
                            with(screen) {
                                Content()
                            }
                        }
                    }
                }
            }
        )
    }
}
