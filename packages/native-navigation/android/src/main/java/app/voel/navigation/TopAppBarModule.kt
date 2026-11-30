@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)

package app.voel.navigation

import android.annotation.SuppressLint
import android.content.Context
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.SearchBar
import androidx.compose.material3.SearchBarDefaults
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.res.painterResource
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.views.ExpoView

class TopAppBarAction : Record {
  @Field val id: String = ""

  @Field val label: String = ""

  // An app drawable, such as a Material Symbol copied in at prebuild.
  @Field val drawable: String = ""
}

class TopAppBarModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VoelTopAppBar")

    View(TopAppBarView::class) {
      Prop("title") { view: TopAppBarView, value: String -> view.title.value = value }
      Prop("subtitle") { view: TopAppBarView, value: String? -> view.subtitle.value = value }
      Prop("backVisible") { view: TopAppBarView, value: Boolean -> view.backVisible.value = value }
      Prop("actions") { view: TopAppBarView, value: List<TopAppBarAction> -> view.actions.value = value }
      Prop("searchPlaceholder") { view: TopAppBarView, value: String? -> view.searchPlaceholder.value = value }
      // Only sets the field when it differs from what was typed, so typing isn't echoed back.
      Prop("searchText") { view: TopAppBarView, value: String? ->
        if (value != null && value != view.searchText.value) view.searchText.value = value
      }
    }
  }
}

// A Material 3 Expressive top app bar. Fixed, not collapsing; the status bar
// inset is left to the view around it.
@SuppressLint("ViewConstructor")
class TopAppBarView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  val title = mutableStateOf("")
  val subtitle = mutableStateOf<String?>(null)
  val backVisible = mutableStateOf(false)
  val actions = mutableStateOf<List<TopAppBarAction>>(emptyList())
  val searchPlaceholder = mutableStateOf<String?>(null)
  val searchText = mutableStateOf("")

  // Sent as React Native events, as react-native-screens sends its own, to the view's tag.
  private fun send(name: String, data: Map<String, String> = emptyMap()) {
    val reactContext = context as? ReactContext ?: return
    val body = Arguments.createMap().apply { data.forEach { (key, value) -> putString(key, value) } }
    UIManagerHelper.getEventDispatcherForReactTag(reactContext, id)
      ?.dispatchEvent(TopAppBarEvent(UIManagerHelper.getSurfaceId(reactContext), id, name, body))
  }

  private val composeView = ComposeView(context).apply {
    setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnDetachedFromWindow)
    setContent { Bar() }
  }

  init {
    addView(composeView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  // Fabric measures a view before it's in a window, where a ComposeView can't compose yet, so the
  // ComposeView is only measured once attached, at the size Yoga gave this view.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
    if (composeView.isAttachedToWindow) measureComposeView()
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    if (composeView.isAttachedToWindow) composeView.layout(0, 0, right - left, bottom - top)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    // React Native doesn't lay out again on its own, so lay out what was skipped.
    post {
      measureComposeView()
      composeView.layout(0, 0, width, height)
    }
  }

  private fun measureComposeView() =
    composeView.measure(
      MeasureSpec.makeMeasureSpec(measuredWidth, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(measuredHeight, MeasureSpec.EXACTLY)
    )

  @Composable
  private fun Bar() {
    // Re-read the theme when the configuration's night mode flips, as the activity handles it itself.
    val uiMode = LocalConfiguration.current.uiMode
    val colorScheme = remember(uiMode) { themeColorScheme(context) }
    MaterialExpressiveTheme(colorScheme = colorScheme) {
      val navigationIcon = @Composable {
        if (backVisible.value) {
          IconButton(onClick = { send("topBack") }) {
            Icon(painterResource(R.drawable.voel_navigation_arrow_back), contentDescription = "Back")
          }
        }
      }
      val actionButtons: @Composable RowScope.() -> Unit = {
        for (action in actions.value) {
          val icon = drawable(context, action.drawable)
          IconButton(onClick = { send("topAction", mapOf("id" to action.id)) }) {
            if (icon != 0) Icon(painterResource(icon), contentDescription = action.label) else Text(action.label)
          }
        }
      }
      Column {
        val subtitleText = subtitle.value
        if (subtitleText == null) {
          TopAppBar(
            title = { Text(title.value) },
            navigationIcon = navigationIcon,
            actions = actionButtons,
            windowInsets = WindowInsets(0),
          )
        } else {
          TopAppBar(
            title = { Text(title.value) },
            subtitle = { Text(subtitleText) },
            navigationIcon = navigationIcon,
            actions = actionButtons,
            windowInsets = WindowInsets(0),
          )
        }
        searchPlaceholder.value?.let { SearchField(it) }
      }
    }
  }

  // A docked Material 3 search field under the bar. Its text stays native; JS hears each change.
  @Composable
  private fun SearchField(placeholder: String) {
    SearchBar(
      inputField = {
        SearchBarDefaults.InputField(
          query = searchText.value,
          onQueryChange = {
            searchText.value = it
            send("topChangeText", mapOf("text" to it))
          },
          onSearch = { send("topSearchButtonPress", mapOf("text" to it)) },
          expanded = false,
          onExpandedChange = {},
          placeholder = { Text(placeholder) },
          leadingIcon = { Icon(painterResource(R.drawable.voel_navigation_search), contentDescription = null) },
        )
      },
      expanded = false,
      onExpandedChange = {},
      modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
      windowInsets = WindowInsets(0),
    ) {}
  }
}

@SuppressLint("DiscouragedApi")
private fun drawable(context: Context, name: String) =
  context.resources.getIdentifier(name, "drawable", context.packageName)

private class TopAppBarEvent(
  surfaceId: Int,
  viewId: Int,
  private val name: String,
  private val body: WritableMap,
) : Event<TopAppBarEvent>(surfaceId, viewId) {
  override fun getEventName() = name

  override fun getEventData() = body
}
