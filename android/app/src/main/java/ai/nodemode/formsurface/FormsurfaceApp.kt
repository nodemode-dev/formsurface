package ai.nodemode.formsurface

import android.app.Application

class FormsurfaceApp : Application() {
    val engine: Engine by lazy { Engine(this) }
}
