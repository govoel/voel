package app

import android.annotation.SuppressLint
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource

@SuppressLint("DiscouragedApi")
@Composable
fun MaterialSymbol(name: String, contentDescription: String?) {
    val context = LocalContext.current
    val id = remember(name) {
        val drawable = "material_symbol_$name"
        context.resources.getIdentifier(drawable, "drawable", context.packageName).also {
            check(it != 0) { "Missing drawable $drawable; add `$name` to symbols/material-symbols.ts and prebuild" }
        }
    }
    Icon(painterResource(id), contentDescription)
}
