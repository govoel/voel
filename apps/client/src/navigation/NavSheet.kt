@file:OptIn(ExperimentalMaterial3Api::class)

package app

import android.annotation.SuppressLint
import android.content.Context
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetValue
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ComposableScope
import expo.modules.kotlin.views.ComposeProps
import expo.modules.kotlin.views.ExpoComposeView
import expo.modules.kotlin.views.OptimizedComposeProps
import expo.modules.ui.UIComposableScope

class NavSheet : Module() {
    override fun definition() = ModuleDefinition {
        View(NavSheetView::class) {
            Events("onDismissed", "onDismissAttempted", "onTransitionEnd")
        }
    }
}

@OptimizedComposeProps
data class NavSheetProps(
    val presented: MutableState<Boolean> = mutableStateOf(true),
    val preventDismiss: MutableState<Boolean> = mutableStateOf(false)
) : ComposeProps

/**
 * A `ModalBottomSheet` holding its child, a `NavStack`.
 *
 * `presented: false` hides it, and `onTransitionEnd` reports it gone. The user dismissing it (swipe down, Back at
 * the stack's root, a tap outside) reports `onDismissed`; while `preventDismiss` holds, the sheet refuses and
 * reports `onDismissAttempted` instead.
 */
@SuppressLint("ViewConstructor")
class NavSheetView(context: Context, appContext: AppContext) :
    ExpoComposeView<NavSheetProps>(context, appContext) {
    override val props = NavSheetProps()

    private val onDismissed by EventDispatcher<NavEmptyEvent>()
    private val onDismissAttempted by EventDispatcher<NavEmptyEvent>()
    private val onTransitionEnd by EventDispatcher<NavEmptyEvent>()

    @Composable
    override fun ComposableScope.Content() {
        val presented = props.presented.value
        val preventDismiss by rememberUpdatedState(props.preventDismiss.value)
        /** Whether the sheet is composed: until it hides, or the user dismissed it. */
        var showing by remember { mutableStateOf(true) }
        /** Set while JS hides the sheet, which nothing refuses. */
        var hiding by remember { mutableStateOf(false) }
        val state = rememberBottomSheetState(
            initialValue = SheetValue.Hidden,
            enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded),
            confirmValueChange = { value ->
                if (value == SheetValue.Hidden && preventDismiss && !hiding) {
                    onDismissAttempted(NavEmptyEvent())
                    false
                } else {
                    true
                }
            }
        )

        LaunchedEffect(presented) {
            if (!presented) {
                if (showing) {
                    hiding = true
                    state.hide()
                    showing = false
                }
                onTransitionEnd(NavEmptyEvent())
            }
        }

        if (!showing) {
            return
        }
        ModalBottomSheet(
            onDismissRequest = {
                // Also called after a refused dismissal, while the sheet still shows.
                if (!state.isVisible) {
                    showing = false
                    if (presented) {
                        onDismissed(NavEmptyEvent())
                    }
                }
            },
            sheetState = state
        ) {
            Box(Modifier.fillMaxSize()) {
                Children(UIComposableScope())
            }
        }
    }
}
