package app

import android.annotation.SuppressLint
import android.content.Context
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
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
class NavStackProps : ComposeProps

class NavScreenKeyEvent(@Field val screenKey: Int) : Record

/** Going back from the screen it is provided to, or `null` on a stack's root screen. */
val LocalNavBack = compositionLocalOf<(() -> Unit)?> { null }

/**
 * A Navigation 3 stack. Its children are `NavScreen`s, bottom first, and JS owns their order.
 *
 * The back stack is the screens that aren't leaving, minus the ones popped natively: Back (system, predictive or
 * the top bar's) pops at once and sends `onDismissed`, and JS removes the screen later. A leaving screen stays a
 * child while Navigation 3 animates it out; once its entry is popped, `onTransitionEnd` lets JS unmount it.
 */
@SuppressLint("ViewConstructor")
class NavStackView(context: Context, appContext: AppContext) :
    ExpoComposeView<NavStackProps>(context, appContext) {
    override val props = NavStackProps()

    private val onDismissed by EventDispatcher<NavScreenKeyEvent>()
    private val onTransitionEnd by EventDispatcher<NavScreenKeyEvent>()

    private var childrenVersion by mutableIntStateOf(0)

    /** Keys popped natively that JS still renders as shown. */
    private val dismissed = mutableStateListOf<Int>()

    /** Keys that were in the back stack. */
    private val shown = mutableSetOf<Int>()

    /** Keys whose entries Navigation 3 popped and disposed. */
    private val exited = mutableSetOf<Int>()

    /** Keys whose exit was reported. */
    private val ended = mutableSetOf<Int>()

    private val exitDecorator = NavEntryDecorator<Int>(
        onPop = { key ->
            exited.add(key as Int)
            endTransitions()
        },
        decorate = { entry -> entry.Content() }
    )

    override fun onComposableChildrenChanged() {
        super.onComposableChildrenChanged()
        childrenVersion++
    }

    private fun screens() = (0 until childCount).mapNotNull { getChildAt(it) as? NavScreenView }

    /** Reports the leaving screens whose entries are gone, or never were in the back stack. */
    private fun endTransitions() {
        val screens = screens()
        for (screen in screens) {
            val key = screen.props.screenKey.value
            if (screen.props.leaving.value && key !in ended && (key in exited || key !in shown)) {
                ended.add(key)
                onTransitionEnd(NavScreenKeyEvent(key))
            }
        }
        val keys = screens.map { it.props.screenKey.value }.toSet()
        shown.retainAll(keys)
        exited.retainAll(keys)
        ended.retainAll(keys)
        dismissed.retainAll(keys)
    }

    @Composable
    override fun ComposableScope.Content() {
        @Suppress("UNUSED_EXPRESSION")
        childrenVersion
        val screens = screens()
        val backStack = screens
            .filter { !it.props.leaving.value && it.props.screenKey.value !in dismissed }
            .map { it.props.screenKey.value }
        shown.addAll(backStack)
        SideEffect { endTransitions() }
        // A stack that leaves composition, like an unselected tab's, gets a new NavDisplay that never had its
        // old entries, so nothing would report their exits.
        DisposableEffect(Unit) { onDispose { shown.clear() } }
        if (backStack.isEmpty()) {
            return
        }
        val back = {
            val key = backStack.last()
            if (backStack.size > 1 && key !in dismissed) {
                dismissed.add(key)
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
