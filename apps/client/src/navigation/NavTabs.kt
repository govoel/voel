@file:OptIn(ExperimentalMaterial3ExpressiveApi::class)

package app

import android.annotation.SuppressLint
import android.content.Context
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Scaffold
import androidx.compose.material3.ShortNavigationBar
import androidx.compose.material3.ShortNavigationBarItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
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
import expo.modules.ui.renderSlot

class NavTabs : Module() {
    override fun definition() = ModuleDefinition {
        View(NavTabsView::class) {
            Events("onTabSelected", "onTabReselected")
        }
    }
}

/** A tab. Its icon is the children of the tabs' `icon:<key>` slot. */
@OptimizedRecord
data class NavTabItem(
    @Field val key: String = "",
    @Field val title: String = ""
) : Record

class NavTabSelectedEvent(@Field val key: String, @Field val counter: Int) : Record

class NavTabReselectedEvent(@Field val key: String) : Record

@OptimizedComposeProps
data class NavTabsProps(
    val tabs: MutableState<List<NavTabItem>> = mutableStateOf(emptyList()),
    val selected: MutableState<String> = mutableStateOf(""),
    val counter: MutableState<Int> = mutableStateOf(0)
) : ComposeProps

/**
 * A Scaffold with a `ShortNavigationBar` over the selected tab's `NavStack`, the children in the order of `tabs`.
 * Each tab keeps its saveable state while another shows.
 *
 * The user selecting a tab counts a selection and reports it with the count. `selected` applies only when its
 * `counter` is at least that count, so props JS sent before the user's latest selection don't undo it.
 */
@SuppressLint("ViewConstructor")
class NavTabsView(context: Context, appContext: AppContext) :
    ExpoComposeView<NavTabsProps>(context, appContext) {
    override val props = NavTabsProps()

    private val onTabSelected by EventDispatcher<NavTabSelectedEvent>()
    private val onTabReselected by EventDispatcher<NavTabReselectedEvent>()

    private var childrenVersion by mutableIntStateOf(0)

    /** The selections the user made, and the last one. */
    private var selections by mutableIntStateOf(0)
    private var userSelected by mutableStateOf("")

    override fun onComposableChildrenChanged() {
        super.onComposableChildrenChanged()
        childrenVersion++
    }

    @Composable
    override fun ComposableScope.Content() {
        @Suppress("UNUSED_EXPRESSION")
        childrenVersion
        val tabs = props.tabs.value
        val stacks = (0 until childCount).mapNotNull { getChildAt(it) as? NavStackView }
        val selected = if (props.counter.value >= selections) props.selected.value else userSelected
        val stateHolder = rememberSaveableStateHolder()

        Scaffold(
            bottomBar = {
                ShortNavigationBar {
                    for (tab in tabs) {
                        val icon = findChildSlotView(this@NavTabsView, "icon:${tab.key}")
                        ShortNavigationBarItem(
                            selected = tab.key == selected,
                            onClick = {
                                if (tab.key == selected) {
                                    onTabReselected(NavTabReselectedEvent(tab.key))
                                } else {
                                    selections++
                                    userSelected = tab.key
                                    onTabSelected(NavTabSelectedEvent(tab.key, selections))
                                }
                            },
                            icon = { icon?.renderSlot() },
                            label = { Text(tab.title) }
                        )
                    }
                }
            }
        ) { padding ->
            Box(Modifier.padding(padding).consumeWindowInsets(padding).fillMaxSize()) {
                val index = tabs.indexOfFirst { it.key == selected }
                val stack = stacks.getOrNull(index)
                if (stack != null) {
                    stateHolder.SaveableStateProvider(selected) {
                        with(UIComposableScope()) {
                            with(stack) {
                                Content()
                            }
                        }
                    }
                }
            }
        }
    }
}
