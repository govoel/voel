@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)

package app

import android.annotation.SuppressLint
import android.content.Context
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.navigationevent.NavigationEventInfo
import androidx.navigationevent.compose.NavigationBackHandler
import androidx.navigationevent.compose.rememberNavigationEventState
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.types.OptimizedRecord
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ComposableScope
import expo.modules.kotlin.views.ComposeProps
import expo.modules.kotlin.views.ExpoComposeView
import expo.modules.kotlin.views.OptimizedComposeProps
import expo.modules.ui.UIComposableScope
import expo.modules.ui.findChildSlotView
import expo.modules.ui.isSlotView
import expo.modules.ui.renderSlot

class NavScreen : Module() {
    override fun definition() = ModuleDefinition {
        View(NavScreenView::class) {
            Events("onItemPress", "onDismissPrevented")
        }
    }
}

/** A header button. Its icon is the children of the screen's `item:<id>` slot. */
@OptimizedRecord
data class NavBarItem(
    @Field val id: String = "",
    @Field val label: String = ""
) : Record

class NavItemPressEvent(@Field val id: String) : Record

class NavEmptyEvent : Record

@OptimizedComposeProps
data class NavScreenProps(
    val screenKey: MutableState<Int> = mutableStateOf(0),
    val title: MutableState<String> = mutableStateOf(""),
    val leaving: MutableState<Boolean> = mutableStateOf(false),
    val preventDismiss: MutableState<Boolean> = mutableStateOf(false),
    val trailingItems: MutableState<List<NavBarItem>> = mutableStateOf(emptyList())
) : ComposeProps

private val BackArrow = ImageVector.Builder(
    name = "Back",
    defaultWidth = 24.dp,
    defaultHeight = 24.dp,
    viewportWidth = 24f,
    viewportHeight = 24f
).addPath(
    pathData = addPathNodes("M20,11H7.83l5.59,-5.59L12,4l-8,8 8,8 1.41,-1.41L7.83,13H20v-2z"),
    fill = SolidColor(Color.Black)
).build()

/**
 * One screen of a `NavStack`: a top app bar over the other children. While `preventDismiss` holds, Back and the bar's back button send `onDismissPrevented` instead.
 */
@SuppressLint("ViewConstructor")
class NavScreenView(context: Context, appContext: AppContext) :
    ExpoComposeView<NavScreenProps>(context, appContext) {
    override val props = NavScreenProps()

    private val onItemPress by EventDispatcher<NavItemPressEvent>()
    private val onDismissPrevented by EventDispatcher<NavEmptyEvent>()

    @Composable
    override fun ComposableScope.Content() {
        val pop = LocalNavBack.current
        val preventDismiss = props.preventDismiss.value
        val back = pop?.let { { if (preventDismiss) onDismissPrevented(NavEmptyEvent()) else it() } }

        // Composed after the stack's own handler, so it gets Back first while dismissal is prevented.
        NavigationBackHandler(
            state = rememberNavigationEventState(NavigationEventInfo.None),
            isBackEnabled = pop != null && preventDismiss,
            onBackCompleted = { onDismissPrevented(NavEmptyEvent()) }
        )

        val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()
        val items = props.trailingItems.value

        Scaffold(
            modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
            topBar = {
                TopAppBar(
                    title = { Text(props.title.value) },
                    navigationIcon = {
                        if (back != null) {
                            IconButton(onClick = back) {
                                Icon(BackArrow, contentDescription = "Back")
                            }
                        }
                    },
                    actions = {
                        for (item in items) {
                            val slot = findChildSlotView(this@NavScreenView, "item:${item.id}")
                            IconButton(
                                onClick = { onItemPress(NavItemPressEvent(item.id)) },
                                modifier = Modifier.semantics { contentDescription = item.label }
                            ) {
                                slot?.renderSlot()
                            }
                        }
                    },
                    scrollBehavior = scrollBehavior
                )
            }
        ) { padding ->
            Box(Modifier.padding(padding).consumeWindowInsets(padding).fillMaxSize()) {
                Children(UIComposableScope()) { !isSlotView(it) }
            }
        }
    }
}
