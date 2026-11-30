package app.voel.navigation

import android.content.Context
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.graphics.Color
import androidx.appcompat.R as AppCompatR
import com.google.android.material.R as MaterialR
import com.google.android.material.color.MaterialColors

// The activity's Material 3 theme as a Compose color scheme, so Compose views
// follow the same build-time scheme as the rest of the app.
internal fun themeColorScheme(context: Context): ColorScheme {
  fun color(attr: Int) = Color(MaterialColors.getColor(context, attr, 0))
  return lightColorScheme(
    primary = color(AppCompatR.attr.colorPrimary),
    onPrimary = color(MaterialR.attr.colorOnPrimary),
    primaryContainer = color(MaterialR.attr.colorPrimaryContainer),
    onPrimaryContainer = color(MaterialR.attr.colorOnPrimaryContainer),
    inversePrimary = color(MaterialR.attr.colorPrimaryInverse),
    secondary = color(MaterialR.attr.colorSecondary),
    onSecondary = color(MaterialR.attr.colorOnSecondary),
    secondaryContainer = color(MaterialR.attr.colorSecondaryContainer),
    onSecondaryContainer = color(MaterialR.attr.colorOnSecondaryContainer),
    tertiary = color(MaterialR.attr.colorTertiary),
    onTertiary = color(MaterialR.attr.colorOnTertiary),
    tertiaryContainer = color(MaterialR.attr.colorTertiaryContainer),
    onTertiaryContainer = color(MaterialR.attr.colorOnTertiaryContainer),
    background = color(android.R.attr.colorBackground),
    onBackground = color(MaterialR.attr.colorOnBackground),
    surface = color(MaterialR.attr.colorSurface),
    onSurface = color(MaterialR.attr.colorOnSurface),
    surfaceVariant = color(MaterialR.attr.colorSurfaceVariant),
    onSurfaceVariant = color(MaterialR.attr.colorOnSurfaceVariant),
    surfaceTint = color(AppCompatR.attr.colorPrimary),
    inverseSurface = color(MaterialR.attr.colorSurfaceInverse),
    inverseOnSurface = color(MaterialR.attr.colorOnSurfaceInverse),
    error = color(AppCompatR.attr.colorError),
    onError = color(MaterialR.attr.colorOnError),
    errorContainer = color(MaterialR.attr.colorErrorContainer),
    onErrorContainer = color(MaterialR.attr.colorOnErrorContainer),
    outline = color(MaterialR.attr.colorOutline),
    outlineVariant = color(MaterialR.attr.colorOutlineVariant),
    surfaceBright = color(MaterialR.attr.colorSurfaceBright),
    surfaceDim = color(MaterialR.attr.colorSurfaceDim),
    surfaceContainer = color(MaterialR.attr.colorSurfaceContainer),
    surfaceContainerHigh = color(MaterialR.attr.colorSurfaceContainerHigh),
    surfaceContainerHighest = color(MaterialR.attr.colorSurfaceContainerHighest),
    surfaceContainerLow = color(MaterialR.attr.colorSurfaceContainerLow),
    surfaceContainerLowest = color(MaterialR.attr.colorSurfaceContainerLowest),
  )
}
