// Gradle init script: resolve Maven Central artifacts through Google's public mirror.
//
// Why: in this container all traffic leaves through one shared egress IP and Maven Central
// (repo.maven.apache.org, served by Cloudflare) regularly answers
//     429 "Your ip has exceeded rate limits"
// which makes Gradle fail with "Received status code 429 from server: Too Many Requests".
// The Google-hosted mirror has the same content (synced about once a day) and is not rate limited.
//
// What it does (pattern from https://blog.gradle.org/maven-central-mirror):
//   1. every repository created by mavenCentral() gets the mirror URL instead;
//   2. the real Maven Central is appended as the LAST repository, so artifacts that are too
//      new for the mirror can still be resolved;
//   3. Robolectric's runtime download of android-all jars (default: repo1.maven.org) is
//      pointed at the mirror as well, unless the build already sets the property.
//
// Use:  ./gradlew -I /path/to/maven-central-mirror.init.gradle.kts <tasks>
//  or:  mkdir -p ~/.gradle/init.d && cp maven-central-mirror.init.gradle.kts ~/.gradle/init.d/

val centralMirrorUrl = "https://maven-central.storage-download.googleapis.com/maven2/"
val centralOriginUrl = "https://repo.maven.apache.org/maven2/"
val centralOriginName = "MavenCentralOrigin"

fun RepositoryHandler.useCentralMirror() {
    withType(MavenArtifactRepository::class.java)
        .matching { it.name == ArtifactRepositoryContainer.DEFAULT_MAVEN_CENTRAL_REPO_NAME }
        .configureEach { setUrl(centralMirrorUrl) }
}

fun RepositoryHandler.appendCentralOrigin() {
    val usesCentral = withType(MavenArtifactRepository::class.java)
        .any { it.name == ArtifactRepositoryContainer.DEFAULT_MAVEN_CENTRAL_REPO_NAME }
    if (usesCentral && findByName(centralOriginName) == null) {
        maven {
            name = centralOriginName
            setUrl(centralOriginUrl)
        }
    }
}

gradle.beforeSettings {
    buildscript.repositories.useCentralMirror()
    pluginManagement.repositories.useCentralMirror()
}

gradle.settingsEvaluated {
    pluginManagement.repositories.appendCentralOrigin()
    dependencyResolutionManagement.repositories.useCentralMirror()
    dependencyResolutionManagement.repositories.appendCentralOrigin()
}

gradle.beforeProject {
    buildscript.repositories.useCentralMirror()
    repositories.useCentralMirror()
    tasks.withType(Test::class.java).configureEach {
        if (!systemProperties.containsKey("robolectric.dependency.repo.url")) {
            systemProperty("robolectric.dependency.repo.url", centralMirrorUrl.trimEnd('/'))
            systemProperty("robolectric.dependency.repo.id", "maven-central-mirror")
        }
    }
}
