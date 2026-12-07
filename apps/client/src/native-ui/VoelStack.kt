@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Modifier
import androidx.navigation3.runtime.NavEntry
import androidx.navigation3.scene.SinglePaneSceneStrategy
import androidx.navigation3.scene.rememberNavigationEventState
import androidx.navigation3.scene.rememberSceneState
import androidx.navigation3.ui.NavDisplay
import androidx.navigationevent.compose.NavigationBackHandler
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.types.OptimizedRecord
import expo.modules.kotlin.views.ComposeProps
import expo.modules.kotlin.views.OptimizedComposeProps
import expo.modules.ui.ExpoUIView
import expo.modules.ui.UIComposableScope
import expo.modules.ui.isSlotWithName
import java.io.Serializable

@OptimizedComposeProps
data class VoelStackProps(
    val entryIds: List<String> = emptyList(),
    val titles: List<String> = emptyList(),
    val blocked: Boolean = false,
    val active: Boolean = true
) : ComposeProps

@OptimizedRecord
data class VoelStackPop(@Field val from: String, @Field val index: Int) : Record, Serializable

@OptimizedRecord
data class VoelStackDisposed(@Field val entryId: String) : Record, Serializable

class VoelStack : Module() {
    override fun definition() = ModuleDefinition {
        ExpoUIView<VoelStackProps>("VoelStack") {
            val onPop by Event<VoelStackPop>()
            val onDisposed by Event<VoelStackDisposed>()

            Content { props ->
                if (props.entryIds.isEmpty()) return@Content

                val stateHolder = rememberSaveableStateHolder()
                val activeIds by rememberUpdatedState(props.entryIds)

                val pop = {
                    if (props.active && props.entryIds.size > 1) {
                        onPop(VoelStackPop(props.entryIds.last(), props.entryIds.size - 2))
                    }
                }
                val entries = props.entryIds.mapIndexed { index, id ->
                    val title = props.titles.getOrElse(index) { "" }
                    NavEntry(id) {
                        DisposableEffect(id) {
                            onDispose {
                                if (id !in activeIds) stateHolder.removeState(id)
                                onDisposed(VoelStackDisposed(id))
                            }
                        }
                        stateHolder.SaveableStateProvider(id) {
                            Scaffold(
                                topBar = {
                                    TopAppBar(
                                        title = { Text(title) },
                                        navigationIcon = {
                                            if (index > 0) {
                                                IconButton(onClick = pop, enabled = props.active && !props.blocked) {
                                                    Icon(
                                                        imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                                                        contentDescription = "Navigate up"
                                                    )
                                                }
                                            }
                                        }
                                    )
                                }
                            ) { insets ->
                                Box(Modifier.fillMaxSize().padding(insets)) {
                                    Children(UIComposableScope()) { child -> isSlotWithName(child, id) }
                                }
                            }
                        }
                    }
                }
                val scene = rememberSceneState(
                    entries,
                    sceneStrategies = listOf(SinglePaneSceneStrategy()),
                    onBack = pop
                )
                val navigation = rememberNavigationEventState(scene)
                // A blocked back must not escape to the surrounding Expo Router stack.
                BackHandler(enabled = props.active && props.blocked && entries.size > 1, onBack = pop)
                NavigationBackHandler(
                    state = navigation,
                    isBackEnabled = props.active && !props.blocked && entries.size > 1,
                    onBackCompleted = pop
                )
                NavDisplay(sceneState = scene, navigationEventState = navigation)
            }
        }
    }
}
