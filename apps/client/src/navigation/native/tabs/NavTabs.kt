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
import androidx.compose.runtime.remember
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

class NavTabs : Module() {
    override fun definition() = ModuleDefinition {
        View(NavTabsView::class) {
            Events("onTabSelected", "onTabReselected")
        }
    }
}

@OptimizedRecord
data class NavTabSymbol(
    @Field val default: String = "",
    @Field val selected: String = ""
) : Record

@OptimizedRecord
data class NavTabItem(
    @Field val key: String = "",
    @Field val title: String = "",
    @Field val materialSymbol: NavTabSymbol = NavTabSymbol()
) : Record

class NavTabSelectedEvent(@Field val key: String, @Field val counter: Int) : Record

class NavTabReselectedEvent(@Field val key: String) : Record

@OptimizedComposeProps
data class NavTabsProps(
    val tabs: MutableState<List<NavTabItem>> = mutableStateOf(emptyList()),
    val selected: MutableState<String> = mutableStateOf(""),
    val counter: MutableState<Int> = mutableStateOf(0)
) : ComposeProps

@SuppressLint("ViewConstructor")
class NavTabsView(context: Context, appContext: AppContext) :
    ExpoComposeView<NavTabsProps>(context, appContext) {
    override val props = NavTabsProps()

    private val onTabSelected by EventDispatcher<NavTabSelectedEvent>()
    private val onTabReselected by EventDispatcher<NavTabReselectedEvent>()

    private var childrenVersion by mutableIntStateOf(0)

    private var userSelections by mutableIntStateOf(0)
    private var userSelected by mutableStateOf("")

    override fun onComposableChildrenChanged() {
        super.onComposableChildrenChanged()
        childrenVersion++
    }

    @Composable
    override fun ComposableScope.Content() {
        val tabs = props.tabs.value
        val stacks = remember(childrenVersion) { (0 until childCount).mapNotNull { getChildAt(it) as? NavStackView } }
        val selected = if (props.counter.value >= userSelections) props.selected.value else userSelected
        val stateHolder = rememberSaveableStateHolder()

        Scaffold(
            bottomBar = {
                ShortNavigationBar {
                    for (tab in tabs) {
                        val isSelected = tab.key == selected
                        ShortNavigationBarItem(
                            selected = isSelected,
                            onClick = {
                                if (isSelected) {
                                    onTabReselected(NavTabReselectedEvent(tab.key))
                                } else {
                                    userSelections++
                                    userSelected = tab.key
                                    onTabSelected(NavTabSelectedEvent(tab.key, userSelections))
                                }
                            },
                            icon = {
                                MaterialSymbol(
                                    name = if (isSelected) tab.materialSymbol.selected else tab.materialSymbol.default,
                                    contentDescription = null
                                )
                            },
                            label = { Text(tab.title) }
                        )
                    }
                }
            }
        ) { padding ->
            Box(Modifier.padding(padding).consumeWindowInsets(padding).fillMaxSize()) {
                val stack = stacks.firstOrNull { it.props.tab.value == selected }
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
